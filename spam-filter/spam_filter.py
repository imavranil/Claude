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


def tokenize(text):
    return re.findall(r"[a-z']+", text.lower())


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
            self.docs[label] += 1
            self.words[label].update(tokenize(text))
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


def leave_one_out(examples):
    """Test on each message using a filter trained on all the others."""
    correct = 0
    for i, (text, label) in enumerate(examples):
        model = SpamFilter(examples[:i] + examples[i + 1:])
        correct += model.is_spam(text) == (label == "spam")
    return correct, len(examples)


def main(args):
    examples = load_messages()
    if args == ["--evaluate"]:
        correct, total = leave_one_out(examples)
        print(f"Leave-one-out accuracy: {correct}/{total} ({correct / total:.0%})")
        return
    message = " ".join(args) or "Claim your free prize now"
    model = SpamFilter(examples)
    p = model.spam_probability(message)
    print(f"{'SPAM' if p > 0.5 else 'NOT SPAM'} ({p:.0%} spam): {message}")
    for word, weight in sorted(model.explain(message), key=lambda x: -abs(x[1])):
        print(f"  {word:<14}{weight:+.2f}")


if __name__ == "__main__":
    main(sys.argv[1:])
