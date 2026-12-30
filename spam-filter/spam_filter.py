"""A small Naive Bayes spam filter in plain Python (no dependencies).

    python spam_filter.py "Claim your free prize now"
    python spam_filter.py --evaluate
"""
import csv
import io
import math
import re
import sys
from collections import Counter
from pathlib import Path

LABELS = ("spam", "ham")
VERDICTS = {"spam": "SPAM", "ham": "NOT SPAM", "unsure": "NOT SURE, no known words"}


def tokenize(text):
    # Phones type curly apostrophes; treat them like straight ones. Apostrophes
    # count only inside a word, so 'free' in quotes is still the word free.
    text = text.lower().replace("\u2019", "'")
    return re.findall(r"[^\W\d_]+(?:'[^\W\d_]+)*", text)


def parse_messages(csv_text):
    """Turn CSV text with label,text columns into (text, label) pairs."""
    return [(row["text"], row["label"]) for row in csv.DictReader(io.StringIO(csv_text))]


def load_messages(path=Path(__file__).with_name("messages.csv")):
    return parse_messages(Path(path).read_text(encoding="utf-8"))


class SpamFilter:
    def __init__(self, examples):
        self.words = {label: Counter() for label in LABELS}
        self.docs = Counter()
        for text, label in examples:
            if label not in LABELS:
                raise ValueError(f"label must be spam or ham, not {label!r}: {text!r}")
            self.docs[label] += 1
            self.words[label].update(tokenize(text))
        if not all(self.docs[label] for label in LABELS):
            raise ValueError("need at least one spam and one ham message to learn from")
        self.vocab = set(self.words["spam"]) | set(self.words["ham"])
        self.totals = {
            label: sum(self.words[label].values()) + len(self.vocab) for label in LABELS
        }

    def word_weight(self, word):
        """Log-odds for one word: above 0 suggests spam, below 0 suggests ham."""
        if word not in self.vocab:
            return 0.0
        # Adding 1 (Laplace smoothing) stops unseen words giving a zero chance.
        spam = (self.words["spam"][word] + 1) / self.totals["spam"]
        ham = (self.words["ham"][word] + 1) / self.totals["ham"]
        return math.log(spam / ham)

    def explain(self, text):
        return [(word, self.word_weight(word)) for word in tokenize(text)]

    def spam_probability(self, text):
        log_odds = math.log(self.docs["spam"] / self.docs["ham"])
        log_odds += sum(weight for _, weight in self.explain(text))
        # Clamped so that very long messages can't overflow exp().
        return 1 / (1 + math.exp(-max(-500, min(500, log_odds))))

    def is_spam(self, text):
        return self.spam_probability(text) > 0.5

    def verdict(self, text):
        """"spam", "ham", or "unsure" when none of the words are known."""
        if not any(word in self.vocab for word in tokenize(text)):
            return "unsure"
        return "spam" if self.is_spam(text) else "ham"


def leave_one_out(examples):
    """Test on each message using a filter trained on all the others.

    Returns (text, label, flagged) for each message.
    """
    return [
        (text, label, SpamFilter(examples[:i] + examples[i + 1:]).is_spam(text))
        for i, (text, label) in enumerate(examples)
    ]


def report(results):
    """Accuracy, plus the two kinds of mistake, which matter differently."""
    missed = [text for text, label, flagged in results if label == "spam" and not flagged]
    blocked = [text for text, label, flagged in results if label == "ham" and flagged]
    spam = sum(label == "spam" for _, label, _ in results)
    total = len(results)
    correct = total - len(missed) - len(blocked)
    lines = [f"Leave-one-out accuracy: {correct}/{total} ({correct / total:.0%})"]
    lines.append(f"Normal messages wrongly flagged: {len(blocked)} of {total - spam}")
    lines += [f"  {text}" for text in blocked]
    lines.append(f"Spam missed: {len(missed)} of {spam}")
    lines += [f"  {text}" for text in missed]
    return "\n".join(lines)


def main(args):
    examples = load_messages()
    if args == ["--evaluate"]:
        print(report(leave_one_out(examples)))
        return
    if args in (["-h"], ["--help"]):
        print(__doc__.strip())
        return
    message = " ".join(args) or "Claim your free prize now"
    model = SpamFilter(examples)
    p = model.spam_probability(message)
    print(f"{VERDICTS[model.verdict(message)]} ({p:.0%} spam): {message}")
    for word, weight in sorted(model.explain(message), key=lambda x: -abs(x[1])):
        print(f"  {word:<14}{weight:+.2f}")


if __name__ == "__main__":
    main(sys.argv[1:])
