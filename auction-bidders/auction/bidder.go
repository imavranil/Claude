package auction

import "fmt"

// Kind is a way of deciding what to bid.
type Kind int

const (
	Learner  Kind = iota // works out from experience how much of its value to bid
	Textbook             // bids what auction theory says is best if everyone does the same
	Honest               // bids exactly what the item is worth to it
	Half                 // always bids half of what the item is worth to it
	kinds
)

func (k Kind) String() string {
	return [...]string{"Learner", "Textbook", "Honest", "Half-price"}[k]
}

const (
	// A learner picks from shares of its value: 0%, 5%, ... 120%. It is allowed
	// to overbid, so it has to find out for itself that this is a bad idea.
	shareStep = 0.05
	shares    = 25

	// How much of each score is left after one more auction. At this rate an
	// auction from 1,000 auctions ago counts about 37% as much as the last one,
	// so a learner can follow rivals that change.
	memory = 0.999
)

func share(i int) float64 { return float64(i) * shareStep }

// Bidder is one seat in the auction room.
type Bidder struct {
	Kind   Kind
	Rivals int // how many others it bids against
	scores [shares]float64
	choice int // the share a learner will bid next
}

// Bid returns the bid for an item that is worth value to this bidder.
func (b *Bidder) Bid(rule Rule, value float64) float64 {
	switch b.Kind {
	case Learner:
		return value * share(b.choice)
	case Textbook:
		return value * TextbookShare(rule, b.Rivals+1)
	case Honest:
		return value
	case Half:
		return value / 2
	}
	panic(fmt.Sprintf("unknown kind of bidder %d", b.Kind))
}

// learn is called after each auction, when the bids are opened. The learner asks
// what every share would have earned against the best rival bid, adds that to the
// share's score, and will bid the share with the best score next time.
func (b *Bidder) learn(rule Rule, value, rival float64) {
	if b.Kind != Learner {
		return
	}
	best := 0
	for i := range b.scores {
		b.scores[i] = b.scores[i]*memory + profit(rule, value, value*share(i), rival)
		if b.scores[i] > b.scores[best] {
			best = i
		}
	}
	b.choice = best
}

// profit is what a bid would have earned against the best rival bid. A tie is
// settled by a fair draw, so it counts as half a win.
func profit(rule Rule, value, bid, rival float64) float64 {
	price := bid
	if rule == SecondPrice {
		price = rival
	}
	switch {
	case bid > rival:
		return value - price
	case bid == rival:
		return (value - price) / 2
	}
	return 0
}
