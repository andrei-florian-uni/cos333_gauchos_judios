"""The AI Comment Checker's hook (Project Design › Application Features).

Every message left with a pebble, when it is placed and when it is edited,
passes through `message_passes(message)` before it is saved (tributes.py). A
message that passes is published at once; one that fails is refused, and the
pebble is kept with the status "rejected", which does not count towards the
limit of one pebble every 30 days.

The checker itself is another team member's task. The design has it ask
Claude Haiku, through the Anthropic API, for a pass-or-fail verdict inside
the request that posts the message, counting a call that errors or times out
as a fail, and storing no verdict. Until it is built, every message passes.
"""


def message_passes(message: str) -> bool:
    """Decide whether a pebble's message may be published.

    Args:
        message: the message, already stripped of surrounding spaces; never empty.

    Returns:
        True to publish it, False to refuse it. For now always True.
    """
    return bool(message)
