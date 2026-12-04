"""IaC Resource Dependency Graph Slicer for Tectonic.

Parses multi-resource Terraform (.tf) and multi-service Docker Compose (.yml)
manifests (even when syntactically broken) into a directed resource dependency
graph, locates the failing resource from compiler error logs, slices ONLY the
failing node + 1-hop referenced neighbors for the Engineer LLM, measures exact
prompt token reduction, and stitches the repaired block back into the full file.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any


@dataclass
class IaCBlock:
    node_id: str
    label: str
    kind: str
    start_line: int
    end_line: int
    raw_text: str


_TOKEN_SPLIT_RE = re.compile(r"[A-Za-z0-9_]+|[^\sA-Za-z0-9_]")
_TF_HEADER_RE = re.compile(
    r'^\s*(resource|data|module|variable|output|provider|terraform|locals)\b(?:\s+"([^"]+)")?(?:\s+"([^"]+)")?\s*\{'
)
_LINE_NUM_RE = re.compile(r"\bline\s+(\d+)\b", re.IGNORECASE)


def estimate_tokens(text: str) -> int:
    """Deterministic subword-calibrated token count (close to OpenAI/Groq BPE)."""
    if not text or not text.strip():
        return 0
    # Combine character heuristic (chars / 3.8) and lexeme count for realistic BPE estimate
    lexemes = len(_TOKEN_SPLIT_RE.findall(text))
    char_est = len(text) / 3.8
    return max(1, int(round((lexemes * 0.55) + (char_est * 0.45))))


def is_terraform_file(target_file: str, code: str = "") -> bool:
    tf_name = (target_file or "").lower()
    if tf_name.endswith(".tf") or "terraform" in tf_name:
        return True
    if not tf_name and ('resource "' in code or 'provider "' in code):
        return True
    return False


def parse_terraform_blocks(code: str) -> tuple[list[IaCBlock], list[dict[str, str]]]:
    """Brace-balanced HCL block parser tolerant of unclosed braces or invalid attributes."""
    lines = code.splitlines()
    blocks: list[IaCBlock] = []
    i = 0
    n = len(lines)

    while i < n:
        m = _TF_HEADER_RE.match(lines[i])
        if not m:
            i += 1
            continue

        kind, arg1, arg2 = m.group(1), m.group(2), m.group(3)
        if kind in ("resource", "data") and arg1 and arg2:
            node_id = f"{arg1}.{arg2}" if kind == "resource" else f"data.{arg1}.{arg2}"
            label = f"{arg1}.{arg2}"
        elif arg1:
            node_id = f"{kind}.{arg1}"
            label = f"{kind}.{arg1}"
        else:
            node_id = kind
            label = kind

        start = i
        depth = lines[i].count("{") - lines[i].count("}")
        i += 1
        while i < n and depth > 0:
            # Guard against unclosed brace eating the next top-level block
            if _TF_HEADER_RE.match(lines[i]) and depth == 1:
                break
            depth += lines[i].count("{") - lines[i].count("}")
            i += 1
        end = i - 1
        raw = "\n".join(lines[start : end + 1])
        blocks.append(
            IaCBlock(
                node_id=node_id,
                label=label,
                kind=kind,
                start_line=start + 1,
                end_line=end + 1,
                raw_text=raw,
            )
        )

    # Extract directed dependency edges: block A references block B
    edges: list[dict[str, str]] = []
    seen_edges: set[tuple[str, str]] = set()
    block_ids = [b.node_id for b in blocks]
    for src in blocks:
        body = src.raw_text
        for dst_id in block_ids:
            if dst_id == src.node_id or dst_id in ("terraform", "locals"):
                continue
            ref_token = dst_id
            if dst_id.startswith("variable."):
                ref_token = f"var.{dst_id.split('.', 1)[1]}"
            if ref_token in body:
                pair = (src.node_id, dst_id)
                if pair not in seen_edges:
                    seen_edges.add(pair)
                    edges.append({"source": src.node_id, "target": dst_id, "relation": "references"})
    return blocks, edges


def parse_compose_blocks(code: str) -> tuple[list[IaCBlock], list[dict[str, str]], str, str]:
    """Indent-aware Docker Compose service parser tolerant of broken YAML syntax."""
    lines = code.splitlines()
    n = len(lines)
    services_idx = -1
    for idx, line in enumerate(lines):
        if re.match(r"^services\s*:\s*$", line):
            services_idx = idx
            break

    if services_idx == -1:
        return [], [], code, ""

    header_text = "\n".join(lines[: services_idx + 1])
    blocks: list[IaCBlock] = []
    footer_start = n

    i = services_idx + 1
    svc_indent: int | None = None

    while i < n:
        line = lines[i]
        if not line.strip() or line.lstrip().startswith("#"):
            i += 1
            continue

        indent = len(line) - len(line.lstrip(" "))
        # Hit another top-level key like `networks:` or `volumes:`
        if indent == 0 and re.match(r"^[A-Za-z0-9_-]+\s*:", line):
            footer_start = i
            break

        if svc_indent is None:
            svc_indent = indent

        if indent == svc_indent and re.match(r"^\s+[A-Za-z0-9_.-]+\s*:", line):
            svc_name = line.strip().split(":", 1)[0].strip()
            start = i
            i += 1
            while i < n:
                nxt = lines[i]
                if not nxt.strip() or nxt.lstrip().startswith("#"):
                    i += 1
                    continue
                nxt_indent = len(nxt) - len(nxt.lstrip(" "))
                if nxt_indent == 0 and re.match(r"^[A-Za-z0-9_-]+\s*:", nxt):
                    break
                if nxt_indent <= svc_indent and re.match(r"^\s+[A-Za-z0-9_.-]+\s*:", nxt):
                    break
                i += 1
            end = i - 1
            while end > start and not lines[end].strip():
                end -= 1
            blocks.append(
                IaCBlock(
                    node_id=f"service.{svc_name}",
                    label=svc_name,
                    kind="service",
                    start_line=start + 1,
                    end_line=end + 1,
                    raw_text="\n".join(lines[start : end + 1]),
                )
            )
        else:
            i += 1

    footer_text = "\n".join(lines[footer_start:]) if footer_start < n else ""

    # Extract service-to-service edges (depends_on, links, or hostname references)
    edges: list[dict[str, str]] = []
    seen_edges: set[tuple[str, str]] = set()
    svc_map = {b.label: b.node_id for b in blocks}
    for src in blocks:
        body_lines = src.raw_text.splitlines()[1:]
        body = "\n".join(body_lines)
        for target_label, target_id in svc_map.items():
            if target_id == src.node_id:
                continue
            if re.search(rf"(?<![A-Za-z0-9_-]){re.escape(target_label)}(?![A-Za-z0-9_-])", body):
                pair = (src.node_id, target_id)
                if pair not in seen_edges:
                    seen_edges.add(pair)
                    rel = "depends_on" if "depends_on" in body else "connects_to"
                    edges.append({"source": src.node_id, "target": target_id, "relation": rel})

    return blocks, edges, header_text, footer_text


def locate_fault_nodes(blocks: list[IaCBlock], error_logs: str) -> list[str]:
    """Ranks IaC graph nodes against compiler error logs to isolate the failing resource."""
    if not blocks:
        return []
    err = error_logs or ""
    err_lower = err.lower()
    line_nums = [int(m.group(1)) for m in _LINE_NUM_RE.finditer(err)]

    attr_hints = [
        "cidr_blocks",
        "vpc_zone_identifier",
        "min_size",
        "max_size",
        "desired_capacity",
        "container_name",
        "deploy",
        "replicas",
        "ports",
        "volumes",
        "ingress",
        "launch_template",
    ]
    matched_attrs = [a for a in attr_hints if a in err_lower]

    scored: list[tuple[int, str]] = []
    for b in blocks:
        score = 0
        raw_lower = b.raw_text.lower()
        # 1. Explicit line number inside block span
        for ln in line_nums:
            if b.start_line <= ln <= b.end_line:
                score += 100
        # 2. Exact node ID or label mentioned in error log
        if b.node_id.lower() in err_lower:
            score += 80
        if b.label.lower() in err_lower:
            score += 60
        for part in b.label.lower().split("."):
            if len(part) > 3 and part in err_lower:
                score += 25
        # 3. Attribute hints present in both error log and block body
        for attr in matched_attrs:
            if attr in raw_lower:
                score += 30
        # 4. Syntax red flags directly inside block (unclosed brace, scalar ports/cidr)
        if b.kind in ("resource", "data") and b.raw_text.count("{") != b.raw_text.count("}"):
            score += 50
        if re.search(r'cidr_blocks\s*=\s*"', b.raw_text) or re.search(r'vpc_zone_identifier\s*=\s*"', b.raw_text):
            score += 40
        if re.search(r"ports:\s*\d+:\d+", b.raw_text):
            score += 40

        scored.append((score, b.node_id))

    scored.sort(key=lambda x: x[0], reverse=True)
    if scored[0][0] == 0:
        return [blocks[0].node_id]

    top_score = scored[0][0]
    return [nid for sc, nid in scored if sc >= max(25, int(top_score * 0.75))][:2]


def slice_iac_by_graph(
    code: str,
    error_logs: str,
    target_file: str = "main.tf",
    max_hops: int = 1,
) -> dict[str, Any]:
    """Builds the IaC Resource Dependency Graph and slices 1-hop context around the fault."""
    is_tf = is_terraform_file(target_file, code)
    header_text, footer_text = "", ""

    if is_tf:
        blocks, edges = parse_terraform_blocks(code)
    else:
        blocks, edges, header_text, footer_text = parse_compose_blocks(code)

    full_tokens = estimate_tokens(code)
    if len(blocks) < 3:
        return {
            "iac_type": "terraform" if is_tf else "compose",
            "slicing_applied": False,
            "reason": "Manifest has fewer than 3 blocks; full manifest kept.",
            "total_nodes": len(blocks),
            "kept_nodes": len(blocks),
            "pruned_nodes": 0,
            "fault_nodes": [b.node_id for b in blocks],
            "selected_nodes": [b.node_id for b in blocks],
            "nodes": [
                {
                    "id": b.node_id,
                    "label": b.label,
                    "kind": b.kind,
                    "role": "fault",
                    "lines": f"L{b.start_line}-L{b.end_line}",
                    "tokens": estimate_tokens(b.raw_text),
                    "code": b.raw_text,
                }
                for b in blocks
            ],
            "edges": edges,
            "full_tokens": full_tokens,
            "sliced_tokens": full_tokens,
            "tokens_saved": 0,
            "reduction_pct": 0.0,
            "sliced_code": code,
        }

    fault_ids = locate_fault_nodes(blocks, error_logs)
    selected: set[str] = set(fault_ids)

    if max_hops >= 99:
        selected = {b.node_id for b in blocks}
    else:
        # Directed N-hop traversal (keep outgoing dependencies needed to validate references)
        frontier = set(fault_ids)
        for _ in range(max(0, max_hops)):
            next_frontier: set[str] = set()
            for e in edges:
                if e["source"] in frontier and e["target"] not in selected:
                    selected.add(e["target"])
                    next_frontier.add(e["target"])
            frontier = next_frontier

    # Preserve original order of kept blocks
    kept_blocks = [b for b in blocks if b.node_id in selected]
    if is_tf:
        sliced_code = "\n\n".join(b.raw_text for b in kept_blocks)
    else:
        parts = [header_text] + [b.raw_text for b in kept_blocks]
        if footer_text.strip():
            parts.append(footer_text)
        sliced_code = "\n".join(parts)

    sliced_tokens = estimate_tokens(sliced_code)
    tokens_saved = max(0, full_tokens - sliced_tokens)
    reduction_pct = round((tokens_saved / full_tokens) * 100.0, 1) if full_tokens > 0 else 0.0

    node_views = []
    for b in blocks:
        role = "fault" if b.node_id in fault_ids else ("neighbor" if b.node_id in selected else "pruned")
        node_views.append(
            {
                "id": b.node_id,
                "label": b.label,
                "kind": b.kind,
                "role": role,
                "lines": f"L{b.start_line}-L{b.end_line}",
                "tokens": estimate_tokens(b.raw_text),
                "code": b.raw_text,
            }
        )

    return {
        "iac_type": "terraform" if is_tf else "compose",
        "slicing_applied": len(kept_blocks) < len(blocks),
        "reason": f"1-hop dependency slice around {', '.join(fault_ids)}",
        "total_nodes": len(blocks),
        "kept_nodes": len(kept_blocks),
        "pruned_nodes": len(blocks) - len(kept_blocks),
        "fault_nodes": fault_ids,
        "selected_nodes": [b.node_id for b in kept_blocks],
        "nodes": node_views,
        "edges": edges,
        "full_tokens": full_tokens,
        "sliced_tokens": sliced_tokens,
        "tokens_saved": tokens_saved,
        "reduction_pct": reduction_pct,
        "sliced_code": sliced_code,
    }


def stitch_repaired_slice(full_code: str, repaired_slice: str, target_file: str = "main.tf") -> str:
    """Replaces updated resource/service blocks from repaired_slice back into full_code."""
    is_tf = is_terraform_file(target_file, full_code)
    if is_tf:
        orig_blocks, _ = parse_terraform_blocks(full_code)
        new_blocks, _ = parse_terraform_blocks(repaired_slice)
        if not orig_blocks or not new_blocks:
            return repaired_slice
        new_map = {b.node_id: b.raw_text for b in new_blocks}
        merged_blocks = [new_map.get(b.node_id, b.raw_text) for b in orig_blocks]
        # Append any genuinely new block the LLM added
        orig_ids = {b.node_id for b in orig_blocks}
        for nb in new_blocks:
            if nb.node_id not in orig_ids:
                merged_blocks.append(nb.raw_text)
        return "\n\n".join(merged_blocks) + "\n"

    orig_blocks, _, header_text, footer_text = parse_compose_blocks(full_code)
    new_blocks, _, _, _ = parse_compose_blocks(repaired_slice)
    if not orig_blocks or not new_blocks:
        return repaired_slice
    new_map = {b.node_id: b.raw_text for b in new_blocks}
    merged_svcs = [new_map.get(b.node_id, b.raw_text) for b in orig_blocks]
    parts = [header_text] + merged_svcs
    if footer_text.strip():
        parts.append(footer_text)
    return "\n".join(parts) + "\n"
