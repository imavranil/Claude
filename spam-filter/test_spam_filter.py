import pytest

from spam_filter import SpamFilter, leave_one_out, load_messages, tokenize


@pytest.fixture(scope="module")
def model():
    return SpamFilter(load_messages())


def test_tokenize_ignores_case_and_punctuation():
    assert tokenize("FREE prize!!! Don't wait") == ["free", "prize", "don't", "wait"]


def test_flags_obvious_spam(model):
    assert model.spam_probability("Claim your free prize now") > 0.9


def test_passes_normal_message(model):
    assert model.spam_probability("Can you review the meeting notes") < 0.1


def test_unknown_words_are_neutral(model):
    assert model.word_weight("zzz") == 0
    assert model.spam_probability("zzz") == pytest.approx(0.5)


def test_very_long_message_does_not_overflow(model):
    assert model.spam_probability("free " * 10000) == pytest.approx(1)
    assert model.spam_probability("meeting " * 10000) == pytest.approx(0)


def test_beats_guessing_on_unseen_messages():
    correct, total = leave_one_out(load_messages())
    assert correct / total > 0.7
