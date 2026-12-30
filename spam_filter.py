"""A tiny Naive Bayes spam filter in plain Python (no dependencies).

Usage: python spam_filter.py "Claim your free prize now"
"""
import math
import re
import sys
from collections import Counter

# Small made-up training set, for demonstration only.
TRAINING = [
    ("Win a free prize now", "spam"),
    ("Claim your cash reward today", "spam"),
    ("Limited offer, click here to win money", "spam"),
    ("Free gift card, claim now", "spam"),
    ("Are we still meeting for lunch today", "ham"),
    ("Please review the project report", "ham"),
    ("Can you call me after class", "ham"),
    ("The meeting notes are attached", "ham"),
]


def tokenize(text):
    return re.findall(r"[a-z']+", text.lower())


class SpamFilter:
    def __init__(self, examples):
        self.words = {"spam": Counter(), "ham": Counter()}
        self.docs = Counter()
        for text, label in examples:
            self.docs[label] += 1
            self.words[label].update(tokenize(text))
        self.vocab = set(self.words["spam"]) | set(self.words["ham"])

    def spam_probability(self, text):
        scores = {}
        for label, counts in self.words.items():
            score = math.log(self.docs[label] / sum(self.docs.values()))
            total = sum(counts.values()) + len(self.vocab)
            for word in tokenize(text):
                if word in self.vocab:
                    score += math.log((counts[word] + 1) / total)
            scores[label] = score
        return 1 / (1 + math.exp(scores["ham"] - scores["spam"]))


if __name__ == "__main__":
    message = " ".join(sys.argv[1:]) or "Claim your free prize now"
    p = SpamFilter(TRAINING).spam_probability(message)
    print(f"{'SPAM' if p > 0.5 else 'NOT SPAM'} ({p:.0%} spam): {message}")
