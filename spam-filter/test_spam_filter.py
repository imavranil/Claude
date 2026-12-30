import pytest

from spam_filter import SpamFilter, leave_one_out, load_messages, main, report, tokenize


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


def test_quotes_and_curly_apostrophes_do_not_hide_words(model):
    assert tokenize("Don\u2019t miss this 'free' prize") == ["don't", "miss", "this", "free", "prize"]
    assert model.spam_probability("claim your 'free' prize") == model.spam_probability("claim your free prize")


def test_accented_words_stay_whole():
    assert tokenize("Café at 10") == ["café", "at"]


def test_verdict_is_unsure_only_without_known_words(model):
    assert model.verdict("zzz") == model.verdict("") == "unsure"
    assert model.verdict("claim your free prize") == "spam"
    assert model.verdict("review the meeting notes") == "ham"


@pytest.mark.parametrize("examples", [[], [("hi", "spam")], [("hi", "Spam"), ("yo", "ham")]])
def test_bad_training_data_gives_a_clear_error(examples):
    with pytest.raises(ValueError, match="spam"):
        SpamFilter(examples)


def test_command_line_agrees_when_unsure(capsys):
    main(["zzz"])
    assert capsys.readouterr().out.startswith("NOT SURE")


def test_report_separates_the_two_kinds_of_mistake():
    text = report([("a", "spam", True), ("b", "spam", False), ("c", "ham", True), ("d", "ham", False)])
    assert text.splitlines() == [
        "Leave-one-out accuracy: 2/4 (50%)",
        "Normal messages wrongly flagged: 1 of 2",
        "  c",
        "Spam missed: 1 of 2",
        "  b",
    ]


def test_beats_guessing_on_unseen_messages():
    results = leave_one_out(load_messages())
    correct = sum(flagged == (label == "spam") for _, label, flagged in results)
    assert correct / len(results) > 0.7
