"""Exercise the SDK translation without network or billable model traffic."""

import json
from contextlib import contextmanager
from unittest.mock import patch

import httpx
from google.genai import types

from app import provider


def test_adapter_pairs_tool_id_and_streams_a_response():
    start = {
        "tools": [
            {
                "name": "view_cart",
                "description": "Read the basket",
                "inputSchema": {"type": "object", "properties": {}},
            }
        ],
        "context": {"message": "What is in my cart?"},
    }
    call = types.Part(
        function_call=types.FunctionCall(name="view_cart", id="call-1", args={})
    )
    text = types.Part.from_text(text="The basket is empty.")

    def chunk(part):
        return types.GenerateContentResponse(
            candidates=[
                types.Candidate(content=types.Content(role="model", parts=[part]))
            ],
            usage_metadata=types.GenerateContentResponseUsageMetadata(
                prompt_token_count=15, candidates_token_count=6
            ),
        )

    with (
        patch.dict(
            "os.environ", {"GEMINI_MODEL": "test-only", "GEMINI_API_KEY": "test-only"}
        ),
        patch("builtins.input", side_effect=[json.dumps(start), '{"items":[]}']),
        patch.object(provider.genai, "Client") as client,
        patch.object(provider, "send") as send,
    ):
        stream = (
            client.return_value.__enter__.return_value.models.generate_content_stream
        )
        stream.side_effect = [[chunk(call)], [chunk(text)]]
        provider.run()
        assert stream.call_count == 2
        response = stream.call_args.kwargs["contents"][-1].parts[0].function_response
        assert response.id == "call-1"
        assert response.response == {"items": []}
        send.assert_any_call(delta=text.text)
        send.assert_any_call(name="view_cart", args={})
        send.assert_called_with(done=True)


@contextmanager
def adapter(*responses):
    """Run the adapter with a message-only context and scripted stream results."""
    start = {"tools": [], "context": {"mode": "order", "message": "chicken biryani"}}
    with (
        patch.dict(
            "os.environ", {"GEMINI_MODEL": "test-only", "GEMINI_API_KEY": "test-only"}
        ),
        patch("builtins.input", side_effect=[json.dumps(start)]),
        patch.object(provider.genai, "Client") as client,
        patch.object(provider, "send") as send,
    ):
        stream = (
            client.return_value.__enter__.return_value.models.generate_content_stream
        )
        stream.side_effect = list(responses)
        yield stream, send


def reply(text):
    return types.GenerateContentResponse(
        candidates=[
            types.Candidate(
                content=types.Content(
                    role="model", parts=[types.Part.from_text(text=text)]
                )
            )
        ]
    )


def test_a_stalled_round_is_retried_once():
    # Live eval case 23 logged a ReadTimeout before the round produced any output.
    with adapter(httpx.ReadTimeout("stalled"), [reply("Which dish?")]) as (
        stream,
        send,
    ):
        provider.main()
        assert stream.call_count == 2
        send.assert_any_call(delta="Which dish?")
        send.assert_called_with(done=True)


def test_a_second_stall_reports_a_timeout_category():
    with adapter(httpx.ReadTimeout("stalled"), httpx.ReadTimeout("stalled")) as (
        stream,
        send,
    ):
        provider.main()
        assert stream.call_count == 2
        send.assert_called_with(error="PROVIDER_TIMEOUT", detail="ReadTimeout")
