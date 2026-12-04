import os
import re
import requests
import chromadb
from state import PipelineState
from utils import get_ollama_host, query_llm
from agents.iac_graph import slice_iac_by_graph, stitch_repaired_slice

def clean_code_fence(raw_text: str) -> str:
    """Strips markdown code fences (```yaml ... ```) if the LLM output includes them."""
    text = raw_text.strip()
    if text.startswith("```"):
        lines = text.split("\n")
        if lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        text = "\n".join(lines).strip()
    return text

def engineer_node(state: PipelineState) -> PipelineState:
    """Performs RAG to fetch official docs, then prompts Qwen LLM to remediate the code."""
    host = get_ollama_host()
    retry_count = state.get("retry_count", 0) + 1
    target_file = state.get("target_file", "docker-compose.yml")
    original_code = state.get("original_code", "")
    error = state.get("error_logs", "")
    
    print(f"\n🛠️ [Engineer Agent]: Diagnosing issue for '{target_file}' (Attempt {retry_count})...")
    
    # 1. RAG RETRIEVAL (Hybrid Dense ChromaDB + Okapi BM25 with Fallback to Direct Syntax Docs)
    print("   🔍 Searching Knowledge Base (Hybrid Dense + BM25) for related syntax rules...")
    context = ""
    try:
        from vector_db.hybrid_rag import hybrid_search

        query_text = f"{target_file} error: {error}"
        rag_out = hybrid_search(query_text, top_k=3, strategy="hybrid")
        retrieved_docs = [r["content"] for r in rag_out.get("results", [])]
        if retrieved_docs:
            context = "\n\n".join(retrieved_docs)
    except Exception as rag_err:
        print(f"   ℹ️ Hybrid vector store query skipped ({rag_err}). Falling back to syntax docs...")

    if not context:
        # Fallback to direct docs for cloud/CI environments without local vector store
        docs_dir = os.path.join(os.path.dirname(os.path.dirname(__file__)), "docs")
        rule_file = "terraform_syntax_rules.txt" if (target_file.endswith(".tf") or "terraform" in target_file.lower()) else "docker_compose_syntax.txt"
        doc_path = os.path.join(docs_dir, rule_file)
        if os.path.exists(doc_path):
            with open(doc_path, "r") as df:
                context = df.read().strip()
        else:
            context = "Adhere strictly to official Docker Compose v3.8 and HashiCorp Terraform HCL2 syntax specifications."

    # 1.5 IaC RESOURCE DEPENDENCY GRAPH SLICING (reduces prompt tokens on multi-resource manifests)
    graph_slice = slice_iac_by_graph(original_code, error, target_file=target_file, max_hops=1)
    code_for_llm = graph_slice["sliced_code"] if graph_slice["slicing_applied"] else original_code
    if graph_slice["slicing_applied"]:
        print(
            f"   🕸️ [IaC Graph Slicer]: Sliced {graph_slice['kept_nodes']}/{graph_slice['total_nodes']} "
            f"resources ({graph_slice['full_tokens']} -> {graph_slice['sliced_tokens']} tokens, "
            f"-{graph_slice['reduction_pct']}%)"
        )

    # 2. LLM PROMPTING WITH CONTEXT & GRAPH-SLICED MANIFEST
    is_tf = target_file.endswith(".tf") or "terraform" in target_file.lower()
    iac_type = "HashiCorp Terraform (HCL)" if is_tf else "Docker Compose (YAML)"
    
    # On a retry, show the Engineer its own rejected attempt (error_logs now holds the sandbox error for it)
    previous_attempt = ""
    if state.get("sandbox_status") == "FAIL" and state.get("proposed_code"):
        previous_attempt = f"""
YOUR PREVIOUS ATTEMPT (REJECTED BY SANDBOX - the ERROR LOG above was produced by this code):
{state["proposed_code"]}

Do not repeat this attempt. Correct the error it caused while still fixing the original manifest.
"""

    print(f"   🧠 Asking LLM to generate verified {iac_type} fix...")
    prompt = f"""You are an elite Site Reliability Engineer and Infrastructure-as-Code compiler expert.
Your task is to fix the syntax or configuration error in the provided {target_file} manifest based on the official documentation rules.

TARGET FILE:
{target_file} ({iac_type})

ERROR LOG:
{error}

OFFICIAL DOCUMENTATION RULES:
{context}

ORIGINAL MANIFEST CODE:
{code_for_llm}
{previous_attempt}
INSTRUCTIONS:
1. Maintain the full structure and all services/resources present in ORIGINAL MANIFEST CODE above.
2. Fix the exact syntax or type error identified in the error log.
3. Respond ONLY with the complete, fixed raw {target_file} code for the provided blocks.
4. Do NOT output markdown code fences (like ```), markdown formatting, or explanations. Return raw code only.
"""
    
    model_choice = state.get("model_choice", "ollama:qwen2.5-coder:3b")
    print(f"   🧠 Synthesizing remediated code using [{model_choice}]...")
    raw_response = query_llm(prompt, model_choice=model_choice, is_json=False, temperature=0.1)
    repaired_slice = clean_code_fence(raw_response)

    if graph_slice["slicing_applied"]:
        fixed_code = stitch_repaired_slice(original_code, repaired_slice, target_file=target_file)
    else:
        fixed_code = repaired_slice

    graph_summary = {k: v for k, v in graph_slice.items() if k != "sliced_code"}
    return {"proposed_code": fixed_code, "graph_metrics": graph_summary}
