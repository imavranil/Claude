package auction

import (
	"errors"
	"math/rand/v2"
)

// Game lets a person take the first bidder's seat. The other bidders keep what
// they have learned so far and learn nothing more. For comparison, the bidder who
// gave up the seat plays the same items against the same rivals.
type Game struct {
	room   *Room
	values []float64
}

// Round is one item in a Game.
type Round struct {
	Result
	ReplacedBid    float64 // what the replaced bidder would have bid
	ReplacedProfit float64 // and what that would have earned
}

// NewGame copies the bidders, so playing does not disturb the room.
func NewGame(room *Room, seed uint64) *Game {
	copied := &Room{Rule: room.Rule, random: rand.New(rand.NewPCG(seed, 2))}
	for _, b := range room.Bidders {
		c := *b
		copied.Bidders = append(copied.Bidders, &c)
	}
	return &Game{room: copied}
}

// Deal starts a round and returns what the item is worth to the person.
func (g *Game) Deal() float64 {
	g.values = g.room.Deal()
	// People bid in whole dollars, so give them a whole value of at least 1.
	g.values[0] = float64(1 + int(g.values[0]))
	return g.values[0]
}

// Play settles the round with the person's bid.
func (g *Game) Play(bid float64) (Round, error) {
	if g.values == nil {
		return Round{}, errors.New("there is no item to bid on yet")
	}
	if !(bid >= 0 && bid <= 2*MaxValue) { // written this way to refuse NaN too
		return Round{}, errors.New("bid between 0 and 200")
	}
	values := g.values
	g.values = nil
	usual := g.room.Bids(values)
	replaced := g.room.Settle(values, usual)
	bids := append([]float64{bid}, usual[1:]...)
	return Round{
		Result:         g.room.Settle(values, bids),
		ReplacedBid:    usual[0],
		ReplacedProfit: replaced.Profit(0),
	}, nil
}
