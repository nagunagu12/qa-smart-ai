from dataclasses import dataclass
import os
from urllib.parse import urlsplit

import httpx
from fastapi import HTTPException

from backend.app.settings_schemas import WorkspaceSettings
from backend.app.settings_store import get_settings, has_saved_settings


@dataclass(frozen=True)
class AIProviderConfig:
    provider: str
    api_key: str = ""
    base_url: str = ""
    model: str = ""


def _is_valid_base_url(base_url: str) -> bool:
    try:
        parsed = urlsplit(base_url)
        hostname = (parsed.hostname or "").lower()
        return (
            parsed.scheme in {"http", "https"}
            and bool(parsed.netloc)
            and not parsed.query
            and not parsed.fragment
            and not parsed.username
            and not parsed.password
            and not (
                parsed.scheme == "http"
                and hostname not in {"localhost", "127.0.0.1", "::1"}
            )
        )
    except ValueError:
        return False


def provider_configuration_status(settings: WorkspaceSettings) -> dict[str, object]:
    is_saved = has_saved_settings()
    provider = (
        settings.ai_provider
        if is_saved
        else os.environ.get("AI_PROVIDER", "mock").strip().lower()
    )
    model = settings.ai_model or os.environ.get("LLM_MODEL", "").strip()
    credentials_configured = bool(os.environ.get("LLM_API_KEY", "").strip())
    external_calls_enabled = is_saved and settings.allow_external_ai_calls

    if provider == "mock":
        configuration_status = "Ready"
        message = "Mock AI is active. It does not make external requests."
    elif provider != "openai-compatible":
        configuration_status = "Invalid provider"
        message = "Choose Mock AI or the supported OpenAI-compatible provider."
    elif not external_calls_enabled:
        configuration_status = "Approval required"
        message = "External AI calls are disabled until explicitly enabled in Settings."
    elif not credentials_configured:
        configuration_status = "Missing credentials"
        message = "Set LLM_API_KEY in the backend environment."
    elif not model:
        configuration_status = "Missing model"
        message = "Set a model in Settings or configure LLM_MODEL on the backend."
    else:
        base_url = os.environ.get(
            "LLM_BASE_URL", "https://api.openai.com/v1"
        ).strip().rstrip("/")
        if not _is_valid_base_url(base_url):
            configuration_status = "Invalid endpoint"
            message = "Configure an HTTPS provider endpoint, or localhost for HTTP."
        else:
            configuration_status = "Ready"
            message = "Provider configuration is ready. Test Connection is optional."

    return {
        "selected_provider": provider,
        "model": model,
        "configuration_status": configuration_status,
        "credentials_configured": credentials_configured,
        "external_calls_enabled": external_calls_enabled,
        "message": message,
    }


def get_ai_provider_config() -> AIProviderConfig:
    is_saved = has_saved_settings()
    settings = get_settings()
    provider = (
        settings.ai_provider
        if is_saved
        else os.environ.get("AI_PROVIDER", "mock").strip().lower()
    )
    if provider == "mock":
        return AIProviderConfig(provider=provider)
    if provider != "openai-compatible":
        raise HTTPException(
            status_code=503,
            detail="Unsupported AI_PROVIDER. Choose 'mock' or 'openai-compatible'.",
        )
    if not is_saved or not settings.allow_external_ai_calls:
        raise HTTPException(
            status_code=409,
            detail=(
                "External AI calls are disabled. Enable them explicitly in Settings "
                "before using this provider."
            ),
        )

    api_key = os.environ.get("LLM_API_KEY", "").strip()
    if not api_key:
        raise HTTPException(
            status_code=503,
            detail="LLM_API_KEY must be configured for the openai-compatible provider.",
        )

    base_url = os.environ.get(
        "LLM_BASE_URL", "https://api.openai.com/v1"
    ).strip().rstrip("/")
    model = settings.ai_model or os.environ.get("LLM_MODEL", "").strip()
    if not model:
        raise HTTPException(
            status_code=503,
            detail="LLM_MODEL must be configured for the openai-compatible provider.",
        )

    if not _is_valid_base_url(base_url):
        raise HTTPException(
            status_code=503,
            detail=(
                "LLM_BASE_URL must be an HTTPS URL, or an HTTP URL on localhost."
            ),
        )
    return AIProviderConfig(
        provider=provider,
        api_key=api_key,
        base_url=base_url,
        model=model,
    )


async def test_provider_connection(config: AIProviderConfig) -> tuple[bool, str]:
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.get(
                f"{config.base_url}/models",
                headers={"Authorization": f"Bearer {config.api_key}"},
            )
            response.raise_for_status()
    except httpx.TimeoutException:
        return False, "The configured provider timed out. Try again later."
    except httpx.HTTPStatusError as exc:
        return (
            False,
            f"The configured provider returned an error (HTTP {exc.response.status_code}).",
        )
    except httpx.RequestError:
        return False, "Could not connect to the configured provider."
    return True, "Provider connection succeeded."


async def request_openai_compatible_completion(
    config: AIProviderConfig,
    system_message: str,
    user_message: str,
) -> str:
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.post(
                f"{config.base_url}/chat/completions",
                headers={"Authorization": f"Bearer {config.api_key}"},
                json={
                    "model": config.model,
                    "temperature": 0.2,
                    "messages": [
                        {"role": "system", "content": system_message},
                        {"role": "user", "content": user_message},
                    ],
                },
            )
            response.raise_for_status()
            envelope = response.json()
            content = envelope["choices"][0]["message"]["content"]
            if not isinstance(content, str):
                raise ValueError("The provider returned an unsupported response.")
            return content
    except httpx.TimeoutException as exc:
        raise HTTPException(
            status_code=504,
            detail="The configured AI provider timed out. Try again later.",
        ) from exc
    except httpx.HTTPStatusError as exc:
        raise HTTPException(
            status_code=502,
            detail=(
                "The configured AI provider returned an error "
                f"(HTTP {exc.response.status_code})."
            ),
        ) from exc
    except httpx.RequestError as exc:
        raise HTTPException(
            status_code=502,
            detail="Could not connect to the configured AI provider.",
        ) from exc
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise HTTPException(
            status_code=502,
            detail="The configured AI provider returned an invalid response.",
        ) from exc
