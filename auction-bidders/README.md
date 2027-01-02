# Auction bidders in Go

Everyone writes down one secret bid and the highest wins. How much should you bid? The learners here start with a random guess and work it out by looking back at past auctions. In a room of learners they end up close to the answer from auction theory, which nobody gave them. Afterwards you can take a seat and bid against them.

It is plain Go with no dependencies. The browser page (through WebAssembly) and the command line run the same `auction` package.

## Run it

You need [Go](https://go.dev/dl/) 1.24 or newer. For the browser version, run this in the folder and open http://localhost:8000:

```
go run . serve
```

It builds the page and serves it from your own computer. Nothing is downloaded or sent anywhere. Use `-port` if 8000 is taken.

For the command line:

```
go run . -learners 1 -half 5
```

```
The last 1000 of 5000 auctions:

bidder          bids (share of value)   won   profit per auction
1 Learner                         65%   38%                10.74
2 Half-price                      50%   12%                 5.23
3 Half-price                      50%   13%                 5.47
4 Half-price                      50%   13%                 5.42
5 Half-price                      50%   12%                 5.01
6 Half-price                      50%   13%                 5.42

Seller gets 46.50 per item. 80% of items go to whoever values them most.
If all 6 bid by the textbook: 83% of value, and the seller gets 71.43.
```

The learner found that rivals who bid only half can be beaten for less than the textbook says. `go run . -help` lists the other options.

To run the tests, and to compare the learners with theory:

```
go test ./...
go run . -evaluate
```

## How it works

Each item is worth a different amount to each bidder, drawn evenly between $0 and $100. Bidders know only their own value. The winner pays either its own bid or the next highest bid, depending on the rule you choose.

There are four kinds of bidder:

- **Learner** works out from experience what share of its value to bid.
- **Textbook** bids what is best if everyone does the same. With `n` bidders that is (n−1)/n of its value when the winner pays its own bid, and all of it when the winner pays the next highest.
- **Honest** bids what the item is worth to it.
- **Half-price** bids half of that.

A learner keeps a score for 25 shares of its value, from 0% to 120%. After every auction it asks what each share would have earned against the best rival bid, and adds that to the scores. Next time it bids the share with the best score. Older auctions slowly fade from the scores, so it can adjust when its rivals change.

When you play, the other bidders stop learning. The bidder whose seat you took plays the same items against the same rivals, so you can compare your profit with its profit.

## How close they get

Averages over 50 rooms of learners for each line, using the last 1,000 of 5,000 auctions:

| Bidders | Learned share, winner pays own bid | Textbook | Learned share, winner pays next highest | Textbook |
|---|---|---|---|---|
| 2 | 47.7% | 50.0% | 100% | 100% |
| 4 | 73.3% | 75.0% | 100% | 100% |
| 6 | 80.7% | 83.3% | 100% | 100% |
| 8 | 85.0% | 87.5% | 100% | 100% |

Theory also says the seller should earn the same under both rules. With four learners the seller gets $58.70 and $60.00 per item, and the textbook figure is $60.00.

The tests check the auctions against exact results from theory, and the learner against the best share found by trying them all.

## Limits

- All the auctions are invented. Nothing here was tested on real bidding, and it is not advice on how to bid.
- Learners see the best rival bid after every auction, even when they lose. Many real auctions don't reveal that, and learning would be slower without it.
- A learner can only pick one share for all its items, in steps of 5%. It can't bid carefully on cheap items and boldly on dear ones. When the winner pays its own bid, learners end up 1 to 3 points below the textbook on average.
- The textbook answers hold only for values drawn evenly from zero and unrelated to each other. In real auctions bidders often value things for similar reasons, and the best bid is different.
- There is no minimum price, no bidding in rounds, and no agreement between bidders.
