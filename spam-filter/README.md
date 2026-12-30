# Spam filter in Python

Type a message and see how likely it is to be spam, and which words tipped the score. It is a Naive Bayes classifier in plain Python. The browser page runs the same `spam_filter.py` through [Pyodide](https://pyodide.org).

![Demo of the spam filter scoring messages](demo.gif)

[Watch the demo as a video](demo.mp4)

## Run it

You need Python 3. The filter has no other dependencies.

```
python spam_filter.py "Claim your free prize now"
python spam_filter.py --evaluate
```

For the browser version, start a local server in this folder and open http://localhost:8000. The page downloads Pyodide from a CDN, so you need to be online.

```
python -m http.server
```

To run the tests:

```
pip install pytest
python -m pytest
```

## How it works

Each word gets a score from how often it appears in spam and in normal messages in `messages.csv`. The scores are added up and turned into a probability. Words the filter has never seen count as zero. If it knows none of the words in a message, it says it is not sure instead of guessing.

## Limits

The training data is 32 short messages made up for this demo. When each message is tested with a filter trained on the other 31, it gets 27 of 32 right (84%). It wrongly flags 3 of the 16 normal messages and misses 2 of the 16 spam ones; `--evaluate` lists them. That is fine for showing the idea, but not for filtering real mail. Add rows to `messages.csv` to train it on more.
