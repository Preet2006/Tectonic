"""Hybrid RAG Engine for Tectonic (ChromaDB Dense ONNX + Okapi BM25 + RRF).

Replaces basic keyword/Ollama-only retrieval with a self-contained persistent
ChromaDB dense vector index (ONNX all-MiniLM-L6-v2) fused with Okapi BM25 via
Reciprocal Rank Fusion (RRF, k=60), plus live rule ingestion & re-indexing.
"""
from __future__ import annotations

import math
import re
import threading
from collections import Counter
from pathlib import Path
from typing import Any

import chromadb

REPO_ROOT = Path(__file__).resolve().parent.parent
DOCS_DIR = REPO_ROOT / "docs"
CHROMA_DIR = Path(__file__).resolve().parent / "chroma_storage"
COLLECTION_NAME = "iac_docs_hybrid"

_TOKEN_RE = re.compile(r"[a-zA-Z0-9_.-]+")
_LOCK = threading.Lock()
_CACHED_CHUNKS: list[dict[str, Any]] = []
_COLLECTION = None


def tokenize(text: str) -> list[str]:
    raw = _TOKEN_RE.findall((text or "").lower())
    out: list[str] = []
    for tok in raw:
        out.append(tok)
        if "_" in tok or "-" in tok or "." in tok:
            out.extend([p for p in re.split(r"[_.-]+", tok) if len(p) > 1])
    return [t for t in out if len(t) > 1]


def load_doc_chunks(docs_dir: Path = DOCS_DIR) -> list[dict[str, Any]]:
    chunks: list[dict[str, Any]] = []
    if not docs_dir.exists():
        return chunks

    files = sorted(list(docs_dir.glob("*.txt")) + list(docs_dir.glob("*.md")))
    for path in files:
        text = path.read_text(encoding="utf-8", errors="replace").strip()
        if not text:
            continue
        iac_type = "terraform" if "terraform" in path.name.lower() else (
            "docker-compose" if "compose" in path.name.lower() else "custom-iac"
        )
        # Split on markdown H2 headings while preserving full section content
        raw_sections = re.split(r"\n(?=##\s+)", text)
        for idx, sec in enumerate(raw_sections):
            cleaned = sec.strip()
            if len(cleaned) < 20:
                continue
            first_line = cleaned.splitlines()[0].lstrip("# ").strip()
            chunks.append(
                {
                    "chunk_id": f"{path.stem}__sec_{idx}",
                    "source": path.name,
                    "iac_type": iac_type,
                    "title": first_line[:110],
                    "content": cleaned,
                }
            )
    return chunks


def _get_collection():
    global _COLLECTION
    if _COLLECTION is not None:
        return _COLLECTION
    CHROMA_DIR.mkdir(parents=True, exist_ok=True)
    client = chromadb.PersistentClient(path=str(CHROMA_DIR))
    _COLLECTION = client.get_or_create_collection(
        name=COLLECTION_NAME,
        metadata={"hnsw:space": "cosine"},
    )
    return _COLLECTION


def reindex_knowledge_base(docs_dir: Path = DOCS_DIR) -> dict[str, Any]:
    """Rebuilds the persistent ChromaDB dense index and refreshes in-memory BM25 corpus."""
    global _CACHED_CHUNKS, _COLLECTION
    with _LOCK:
        chunks = load_doc_chunks(docs_dir)
        CHROMA_DIR.mkdir(parents=True, exist_ok=True)
        client = chromadb.PersistentClient(path=str(CHROMA_DIR))
        try:
            client.delete_collection(COLLECTION_NAME)
        except Exception:
            pass
        col = client.create_collection(
            name=COLLECTION_NAME,
            metadata={"hnsw:space": "cosine"},
        )
        if chunks:
            col.add(
                ids=[c["chunk_id"] for c in chunks],
                documents=[f"{c['title']}\n{c['content']}" for c in chunks],
                metadatas=[
                    {"source": c["source"], "iac_type": c["iac_type"], "title": c["title"]}
                    for c in chunks
                ],
            )
        _COLLECTION = col
        _CACHED_CHUNKS = chunks
        return {
            "collection": COLLECTION_NAME,
            "total_chunks": len(chunks),
            "sources": sorted({c["source"] for c in chunks}),
        }


def _ensure_loaded() -> list[dict[str, Any]]:
    global _CACHED_CHUNKS
    if not _CACHED_CHUNKS:
        chunks = load_doc_chunks()
        col = _get_collection()
        if col.count() != len(chunks):
            reindex_knowledge_base()
        else:
            _CACHED_CHUNKS = chunks
    return _CACHED_CHUNKS


def bm25_rank(query: str, chunks: list[dict[str, Any]], k1: float = 1.5, b: float = 0.75) -> dict[str, float]:
    """Computes genuine Okapi BM25 scores over the document chunks."""
    if not chunks:
        return {}
    q_tokens = tokenize(query)
    if not q_tokens:
        return {c["chunk_id"]: 0.0 for c in chunks}

    doc_tokens = [tokenize(f"{c['title']} {c['content']}") for c in chunks]
    doc_lens = [len(dt) for dt in doc_tokens]
    avgdl = (sum(doc_lens) / len(doc_lens)) or 1.0
    n_docs = len(chunks)

    df: Counter[str] = Counter()
    for dt in doc_tokens:
        for term in set(dt):
            df[term] += 1

    scores: dict[str, float] = {}
    for idx, chunk in enumerate(chunks):
        tf = Counter(doc_tokens[idx])
        dl = doc_lens[idx]
        score = 0.0
        for qt in q_tokens:
            freq = tf.get(qt, 0)
            if freq == 0:
                continue
            idf = math.log(1.0 + (n_docs - df[qt] + 0.5) / (df[qt] + 0.5))
            denom = freq + k1 * (1.0 - b + b * (dl / avgdl))
            score += idf * ((freq * (k1 + 1.0)) / denom)
        scores[chunk["chunk_id"]] = round(score, 4)
    return scores


def dense_rank(query: str, chunks: list[dict[str, Any]]) -> dict[str, float]:
    """Queries persistent ChromaDB ONNX dense index and returns cosine similarities [0..1]."""
    if not chunks:
        return {}
    try:
        col = _get_collection()
        n_res = min(len(chunks), max(col.count(), 1))
        if col.count() == 0:
            return {c["chunk_id"]: 0.0 for c in chunks}
        res = col.query(query_texts=[query], n_results=n_res)
        ids = res.get("ids", [[]])[0]
        dists = res.get("distances", [[]])[0]
        scores = {c["chunk_id"]: 0.0 for c in chunks}
        for cid, dist in zip(ids, dists):
            # Chroma cosine distance = 1 - cosine_similarity
            scores[cid] = round(max(0.0, 1.0 - float(dist)), 4)
        return scores
    except Exception:
        return {c["chunk_id"]: 0.0 for c in chunks}


def hybrid_search(
    query: str,
    top_k: int = 5,
    strategy: str = "hybrid",
    rrf_k: int = 60,
) -> dict[str, Any]:
    """Retrieves top_k IaC rule chunks using Hybrid (Dense + BM25 RRF), Dense, or BM25."""
    chunks = _ensure_loaded()
    strat = (strategy or "hybrid").lower()
    if strat not in ("hybrid", "dense", "bm25"):
        strat = "hybrid"

    bm25_scores = bm25_rank(query, chunks) if strat in ("hybrid", "bm25") else {c["chunk_id"]: 0.0 for c in chunks}
    dense_scores = dense_rank(query, chunks) if strat in ("hybrid", "dense") else {c["chunk_id"]: 0.0 for c in chunks}

    bm25_order = [cid for cid, _ in sorted(bm25_scores.items(), key=lambda kv: kv[1], reverse=True)]
    dense_order = [cid for cid, _ in sorted(dense_scores.items(), key=lambda kv: kv[1], reverse=True)]

    bm25_pos = {cid: i + 1 for i, cid in enumerate(bm25_order)}
    dense_pos = {cid: i + 1 for i, cid in enumerate(dense_order)}

    ranked: list[dict[str, Any]] = []
    for c in chunks:
        cid = c["chunk_id"]
        b_s = bm25_scores.get(cid, 0.0)
        d_s = dense_scores.get(cid, 0.0)
        if strat == "bm25":
            final_score = b_s
        elif strat == "dense":
            final_score = d_s
        else:
            # Reciprocal Rank Fusion (RRF) scaled to 0..100 for readability
            rrf = (1.0 / (rrf_k + dense_pos[cid])) + (1.0 / (rrf_k + bm25_pos[cid]))
            final_score = round(rrf * 1000.0, 3)

        ranked.append(
            {
                **c,
                "score": round(final_score, 3),
                "bm25_score": b_s,
                "dense_score": d_s,
                "strategy": strat,
            }
        )

    ranked.sort(key=lambda x: x["score"], reverse=True)
    return {
        "query": query,
        "strategy": strat,
        "total_chunks": len(chunks),
        "sources": sorted({c["source"] for c in chunks}),
        "results": ranked[: max(1, top_k)],
    }


def ingest_rule_document(filename: str, title: str, content: str) -> dict[str, Any]:
    """Saves a new IaC syntax rule section into docs/ and immediately re-indexes ChromaDB."""
    safe_name = re.sub(r"[^a-zA-Z0-9_.-]+", "_", (filename or "custom_iac_rules.txt").strip())
    if not safe_name.endswith((".txt", ".md")):
        safe_name = f"{safe_name}.txt"

    DOCS_DIR.mkdir(parents=True, exist_ok=True)
    target_path = DOCS_DIR / safe_name

    clean_title = (title or "Custom IaC Rule").strip().lstrip("# ")
    clean_body = (content or "").strip()
    if not clean_body:
        raise ValueError("Rule content cannot be empty.")

    section_block = f"\n\n## {clean_title}\n{clean_body}\n"
    if target_path.exists():
        existing = target_path.read_text(encoding="utf-8", errors="replace").rstrip()
        target_path.write_text(existing + section_block, encoding="utf-8")
    else:
        target_path.write_text(f"# {safe_name}\n{section_block.lstrip()}", encoding="utf-8")

    stats = reindex_knowledge_base()
    return {
        "ok": True,
        "saved_to": safe_name,
        "title": clean_title,
        **stats,
    }


if __name__ == "__main__":
    summary = reindex_knowledge_base()
    print(f"Indexed {summary['total_chunks']} chunks into ChromaDB ({summary['collection']}): {summary['sources']}")
