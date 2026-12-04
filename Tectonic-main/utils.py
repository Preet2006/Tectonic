import json
import os
import subprocess
import time
import requests
from dotenv import load_dotenv
from metrics import LLM_REQUESTS, LLM_DURATION, split_model

# Automatically load environment variables from the project root
load_dotenv(os.path.join(os.path.dirname(__file__), ".env"))

_CACHED_OLLAMA_HOST = None
_CACHED_FREELLMAPI_BASE = None


def get_freellmapi_base_url() -> str:
    """Discovers the FreeLLMAPI OpenAI-compatible base URL (default :31415/v1)."""
    global _CACHED_FREELLMAPI_BASE
    env_url = (os.getenv("FREELLMAPI_BASE_URL") or "").strip().rstrip("/")
    if env_url:
        if not env_url.endswith("/v1") and not env_url.endswith("/chat/completions"):
            env_url = f"{env_url}/v1"
        return env_url.replace("/chat/completions", "")

    if _CACHED_FREELLMAPI_BASE:
        return _CACHED_FREELLMAPI_BASE

    candidates = [
        "http://127.0.0.1:31415/v1",
        "http://127.0.0.1:31416/v1",
        "http://localhost:31416/v1",
        "http://host.docker.internal:31415/v1",
    ]
    # Also try WSL2 Windows host gateway IP if /etc/resolv.conf has a nameserver
    try:
        with open("/etc/resolv.conf", "r", encoding="utf-8") as fh:
            for line in fh:
                if line.startswith("nameserver"):
                    gw = line.split()[1].strip()
                    candidates.append(f"http://{gw}:31415/v1")
                    break
    except Exception:
        pass

    for base in candidates:
        try:
            r = requests.get(f"{base}/models", timeout=1.0)
            if r.status_code in (200, 401, 403):
                _CACHED_FREELLMAPI_BASE = base
                return base
        except Exception:
            continue
    return "http://127.0.0.1:31415/v1"


def _post_freellmapi(url: str, api_key: str, payload: dict, timeout: int = 45) -> dict:
    """Posts to FreeLLMAPI directly, falling back to Docker bridge (:31416) for Windows host loopback."""
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    urls_to_try = [url]
    if ":31415" in url:
        urls_to_try.append(url.replace(":31415", ":31416"))
    elif "127.0.0.1:31416" not in url:
        urls_to_try.append("http://127.0.0.1:31416/v1/chat/completions")

    last_err = None
    for target in urls_to_try:
        try:
            res = requests.post(target, headers=headers, json=payload, timeout=timeout)
            res.raise_for_status()
            return res.json()
        except requests.exceptions.ConnectionError as exc:
            last_err = exc
            continue
    raise last_err or RuntimeError("FreeLLMAPI unreachable on :31415 and Docker bridge :31416")

def get_ollama_host() -> str:
    """
    Dynamically discovers the correct host address for Ollama, whether running
    inside Docker (host.docker.internal), native WSL2 (localhost / gateway IP),
    or direct host environment.
    """
    global _CACHED_OLLAMA_HOST
    if _CACHED_OLLAMA_HOST:
        return _CACHED_OLLAMA_HOST

    # 1. Check environment variable override
    env_host = os.getenv("OLLAMA_HOST_IP")
    if env_host:
        _CACHED_OLLAMA_HOST = env_host
        return env_host

    # 2. Candidate hosts to probe
    candidates = [
        "host.docker.internal",
        "localhost",
        "127.0.0.1",
        "172.22.16.1"
    ]

    for host in candidates:
        try:
            res = requests.get(f"http://{host}:11434/api/tags", timeout=1.0)
            if res.status_code == 200:
                _CACHED_OLLAMA_HOST = host
                return host
        except Exception:
            continue

    return "host.docker.internal"

def _call_provider(prompt: str, model_choice: str = "ollama:qwen2.5-coder:3b", is_json: bool = False, temperature: float = 0.0) -> str:
    """
    Unified multi-provider inference engine. Routes requests to either:
    1. Local Ollama (air-gapped, zero-cost, private)
    2. GroqCloud LPU (high-throughput, 500 T/s, deep coder models)
    """
    selected = model_choice or "ollama:qwen2.5-coder:3b"
    
    if selected.startswith("groq:"):
        model_name = selected.replace("groq:", "").strip()
        groq_key = os.getenv("GROQ_API_KEY", "")
        if not groq_key:
            raise ValueError("GROQ_API_KEY environment variable is not configured.")
            
        headers = {
            "Authorization": f"Bearer {groq_key}",
            "Content-Type": "application/json"
        }
        system_role = (
            "You are a DevOps Security Gatekeeper. Respond ONLY in valid JSON format."
            if is_json else
            "You are an elite Site Reliability Engineer and IaC compiler expert. Respond ONLY with raw code without markdown formatting."
        )
        payload = {
            "model": model_name,
            "messages": [
                {"role": "system", "content": system_role},
                {"role": "user", "content": prompt}
            ],
            "temperature": temperature
        }
        if is_json:
            payload["response_format"] = {"type": "json_object"}
            
        for attempt in range(2):
            try:
                res = requests.post("https://api.groq.com/openai/v1/chat/completions", headers=headers, json=payload, timeout=40)
                if res.status_code == 429 and attempt == 0:
                    time.sleep(2.5)
                    continue
                res.raise_for_status()
                return res.json()["choices"][0]["message"]["content"].strip()
            except requests.exceptions.RequestException as e:
                if os.getenv("NVIDIA_API_KEY"):
                    print("⚠️ [LLM Engine]: Groq request issue. Seamlessly failing over to NVIDIA NIM...")
                    return _call_provider(prompt, model_choice="nvidia:meta/llama-3.2-11b-vision-instruct", is_json=is_json, temperature=temperature)
                if attempt == 1:
                    raise

    elif selected.startswith("freellmapi:"):
        model_name = selected.replace("freellmapi:", "").strip() or os.getenv("FREELLMAPI_MODEL", "auto")
        fl_key = (os.getenv("FREELLMAPI_KEY") or os.getenv("FREELLMAPI_API_KEY") or "").strip()
        if not fl_key:
            raise ValueError("FREELLMAPI_KEY environment variable is not configured in .env.")

        base_url = get_freellmapi_base_url()
        headers = {
            "Authorization": f"Bearer {fl_key}",
            "Content-Type": "application/json",
        }
        system_role = (
            "You are a DevOps Security Gatekeeper. Respond ONLY in valid JSON format."
            if is_json else
            "You are an elite Site Reliability Engineer and IaC compiler expert. Respond ONLY with raw code without markdown formatting."
        )
        payload = {
            "model": model_name,
            "messages": [
                {"role": "system", "content": system_role},
                {"role": "user", "content": prompt},
            ],
            "temperature": temperature,
        }
        if is_json:
            payload["response_format"] = {"type": "json_object"}

        data = _post_freellmapi(f"{base_url}/chat/completions", fl_key, payload, timeout=45)
        return data["choices"][0]["message"]["content"].strip()

    elif selected.startswith("nvidia:"):
        model_name = selected.replace("nvidia:", "").strip()
        nv_key = os.getenv("NVIDIA_API_KEY", "")
        if not nv_key:
            raise ValueError("NVIDIA_API_KEY environment variable is not configured.")
            
        headers = {
            "Authorization": f"Bearer {nv_key}",
            "Content-Type": "application/json"
        }
        system_role = (
            "You are a DevOps Security Gatekeeper. Respond ONLY in valid JSON format."
            if is_json else
            "You are an elite Site Reliability Engineer and IaC compiler expert. Respond ONLY with raw code without markdown formatting."
        )
        payload = {
            "model": model_name,
            "messages": [
                {"role": "system", "content": system_role},
                {"role": "user", "content": prompt}
            ],
            "temperature": temperature
        }
        if is_json:
            payload["response_format"] = {"type": "json_object"}
            
        res = requests.post("https://integrate.api.nvidia.com/v1/chat/completions", headers=headers, json=payload, timeout=40)
        res.raise_for_status()
        return res.json()["choices"][0]["message"]["content"].strip()
        
    else:
        # Local Ollama
        host = get_ollama_host()
        model_name = selected.replace("ollama:", "").strip() or "qwen2.5-coder:3b"
        payload = {
            "model": model_name,
            "prompt": prompt,
            "stream": False,
            "options": {
                "temperature": temperature,
                "top_p": 0.1 if is_json else 0.2
            }
        }
        if is_json:
            payload["format"] = "json"
            
        res = requests.post(f"http://{host}:11434/api/generate", json=payload, timeout=60).json()
        return res.get("response", "").strip()

def query_llm(prompt: str, model_choice: str = "ollama:qwen2.5-coder:3b", is_json: bool = False, temperature: float = 0.0) -> str:
    """Single LLM entry point: routes via _call_provider and records Prometheus latency/error metrics."""
    provider, model = split_model(model_choice or "ollama:qwen2.5-coder:3b")
    start = time.perf_counter()
    status = "error"
    try:
        result = _call_provider(prompt, model_choice, is_json, temperature)
        status = "success"
        return result
    finally:
        LLM_DURATION.labels(provider, model).observe(time.perf_counter() - start)
        LLM_REQUESTS.labels(provider, model, status).inc()


def query_chat_llm(
    system_prompt: str,
    user_prompt: str,
    model_choice: str = "freellmapi:auto",
    temperature: float = 0.2,
) -> str:
    """Conversational LLM helper for the RAG Knowledge Base assistant."""
    selected = model_choice or "freellmapi:auto"
    provider, model = split_model(selected)
    start = time.perf_counter()
    status = "error"
    try:
        if selected.startswith("freellmapi:"):
            model_name = selected.replace("freellmapi:", "").strip() or "auto"
            fl_key = (os.getenv("FREELLMAPI_KEY") or os.getenv("FREELLMAPI_API_KEY") or "").strip()
            if not fl_key:
                raise ValueError("FREELLMAPI_KEY is not set in .env.")
            base_url = get_freellmapi_base_url()
            data = _post_freellmapi(
                f"{base_url}/chat/completions",
                fl_key,
                {
                    "model": model_name,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    "temperature": temperature,
                },
                timeout=45,
            )
            reply = data["choices"][0]["message"]["content"].strip()
        elif selected.startswith("groq:"):
            model_name = selected.replace("groq:", "").strip()
            groq_key = os.getenv("GROQ_API_KEY", "").strip()
            if not groq_key:
                raise ValueError("GROQ_API_KEY is not set in .env.")
            res = requests.post(
                "https://api.groq.com/openai/v1/chat/completions",
                headers={"Authorization": f"Bearer {groq_key}", "Content-Type": "application/json"},
                json={
                    "model": model_name,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    "temperature": temperature,
                },
                timeout=45,
            )
            res.raise_for_status()
            reply = res.json()["choices"][0]["message"]["content"].strip()
        else:
            host = get_ollama_host()
            model_name = selected.replace("ollama:", "").strip() or "qwen2.5-coder:3b"
            res = requests.post(
                f"http://{host}:11434/api/generate",
                json={
                    "model": model_name,
                    "prompt": f"{system_prompt}\n\nUser: {user_prompt}\nAssistant:",
                    "stream": False,
                    "options": {"temperature": temperature},
                },
                timeout=60,
            )
            res.raise_for_status()
            reply = res.json().get("response", "").strip()

        status = "success"
        return reply
    finally:
        LLM_DURATION.labels(provider, model).observe(time.perf_counter() - start)
        LLM_REQUESTS.labels(provider, model, status).inc()
