// Package auction runs sealed-bid auctions between simple bidders, some of which
// learn how to bid.
package auction

import (
	"errors"
	"math/rand/v2"
)

// Rule says what the winner pays.
type Rule int

const (
	FirstPrice  Rule = iota // the winner pays its own bid
	SecondPrice             // the winner pays the next highest bid
)

const (
	// MaxValue is the most an item can be worth to a bidder. Each bidder's value
	// is drawn afresh for every item, evenly between 0 and MaxValue.
	MaxValue = 100.0

	MinBidders = 2
	MaxBidders = 8
)

// TextbookShare is the share of its value that a bidder should bid if everybody
// else does the same. Every bid is then a best reply to the others (a Nash
// equilibrium). It holds for values drawn evenly from zero upwards.
func TextbookShare(rule Rule, bidders int) float64 {
	if rule == SecondPrice {
		return 1
	}
	return float64(bidders-1) / float64(bidders)
}

// TextbookPrice is the average sale price when everybody bids by the textbook.
// It is the same under both rules.
func TextbookPrice(bidders int) float64 {
	return MaxValue * float64(bidders-1) / float64(bidders+1)
}

// Result is one finished auction.
type Result struct {
	Values []float64
	Bids   []float64
	Winner int
	Price  float64
}

// Profit is what the auction was worth to one bidder.
func (r Result) Profit(seat int) float64 {
	if seat != r.Winner {
		return 0
	}
	return r.Values[seat] - r.Price
}

// BestUse reports whether the item went to the bidder who valued it most.
func (r Result) BestUse() bool {
	for _, v := range r.Values {
		if v > r.Values[r.Winner] {
			return false
		}
	}
	return true
}

// Room is a fixed group of bidders who meet in one auction after another.
type Room struct {
	Rule    Rule
	Bidders []*Bidder
	random  *rand.Rand
}

// NewRoom seats one bidder of each given kind. The same seed gives the same auctions.
func NewRoom(rule Rule, seats []Kind, seed uint64) (*Room, error) {
	if rule != FirstPrice && rule != SecondPrice {
		return nil, errors.New("unknown auction rule")
	}
	if len(seats) < MinBidders || len(seats) > MaxBidders {
		return nil, errors.New("an auction needs 2 to 8 bidders")
	}
	room := &Room{Rule: rule, random: rand.New(rand.NewPCG(seed, 1))}
	for _, kind := range seats {
		if kind < 0 || kind >= kinds {
			return nil, errors.New("unknown kind of bidder")
		}
		b := &Bidder{Kind: kind, Rivals: len(seats) - 1}
		if kind == Learner {
			b.choice = room.random.IntN(shares) // a learner starts with a random guess
		}
		room.Bidders = append(room.Bidders, b)
	}
	return room, nil
}

// Deal draws what the next item is worth to each bidder.
func (room *Room) Deal() []float64 {
	values := make([]float64, len(room.Bidders))
	for i := range values {
		values[i] = room.random.Float64() * MaxValue
	}
	return values
}

// Bids asks every bidder for a bid.
func (room *Room) Bids(values []float64) []float64 {
	bids := make([]float64, len(values))
	for i, b := range room.Bidders {
		bids[i] = b.Bid(room.Rule, values[i])
	}
	return bids
}

// Settle opens the bids and finds the winner and the price.
func (room *Room) Settle(values, bids []float64) Result {
	winner, tied := 0, 1
	for i := 1; i < len(bids); i++ {
		switch {
		case bids[i] > bids[winner]:
			winner, tied = i, 1
		case bids[i] == bids[winner]:
			tied++
			if room.random.IntN(tied) == 0 { // every tied bidder is equally likely to win
				winner = i
			}
		}
	}
	price := bids[winner]
	if room.Rule == SecondPrice {
		price = bestRival(bids, winner)
	}
	return Result{Values: values, Bids: bids, Winner: winner, Price: price}
}

// Run holds one auction and lets the learners learn from it.
func (room *Room) Run() Result {
	values := room.Deal()
	result := room.Settle(values, room.Bids(values))
	for i, b := range room.Bidders {
		b.learn(room.Rule, values[i], bestRival(result.Bids, i))
	}
	return result
}

func bestRival(bids []float64, seat int) float64 {
	best := 0.0
	for i, bid := range bids {
		if i != seat && bid > best {
			best = bid
		}
	}
	return best
}
