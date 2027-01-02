package auction

import (
	"math"
	"testing"
)

func room(t *testing.T, rule Rule, seed uint64, seats ...Kind) *Room {
	t.Helper()
	r, err := NewRoom(rule, seats, seed)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func near(t *testing.T, what string, got, want, within float64) {
	t.Helper()
	if !(math.Abs(got-want) <= within) {
		t.Errorf("%s: got %.3f, want %.3f (within %.3f)", what, got, want, within)
	}
}

func repeat(kind Kind, n int) []Kind {
	seats := make([]Kind, n)
	for i := range seats {
		seats[i] = kind
	}
	return seats
}

func TestSettle(t *testing.T) {
	values := []float64{90, 50, 80}
	bids := []float64{40, 30, 60}
	for _, c := range []struct {
		rule          Rule
		price, profit float64
	}{{FirstPrice, 60, 20}, {SecondPrice, 40, 40}} {
		r := room(t, c.rule, 1, Honest, Honest, Honest).Settle(values, bids)
		if r.Winner != 2 || r.Price != c.price || r.Profit(2) != c.profit || r.Profit(0) != 0 {
			t.Errorf("rule %d: got winner %d, price %v, profits %v and %v", c.rule, r.Winner, r.Price, r.Profit(2), r.Profit(0))
		}
		if r.BestUse() {
			t.Error("bidder 0 valued the item most, but BestUse is true")
		}
	}
}

func TestOverbiddingCanLoseMoney(t *testing.T) {
	r := room(t, SecondPrice, 1, Honest, Honest).Settle([]float64{50, 70}, []float64{80, 70})
	if r.Winner != 0 || r.Profit(0) != -20 {
		t.Errorf("got winner %d and profit %v, want 0 and -20", r.Winner, r.Profit(0))
	}
}

func TestTiesAreDrawnFairly(t *testing.T) {
	for _, rule := range []Rule{FirstPrice, SecondPrice} {
		r := room(t, rule, 1, Honest, Honest, Honest, Honest)
		wins := make([]int, 4)
		for range 30000 {
			result := r.Settle([]float64{60, 60, 60, 60}, []float64{50, 10, 50, 50})
			wins[result.Winner]++
			if result.Price != 50 {
				t.Fatalf("rule %d: a tie at 50 sold for %v", rule, result.Price)
			}
		}
		if wins[1] != 0 {
			t.Error("the lowest bid won")
		}
		for _, i := range []int{0, 2, 3} {
			near(t, "share of ties won", float64(wins[i])/30000, 1.0/3, 0.015)
		}
	}
}

// What a learner thinks a bid would have earned must match what the auction pays.
func TestProfitMatchesSettle(t *testing.T) {
	for _, rule := range []Rule{FirstPrice, SecondPrice} {
		r := room(t, rule, 7, Honest, Half, Honest)
		for range 2000 {
			values := r.Deal()
			bids := r.Bids(values)
			bids[0] = values[0] * r.random.Float64() * 1.2
			near(t, "profit", profit(rule, values[0], bids[0], bestRival(bids, 0)), r.Settle(values, bids).Profit(0), 1e-9)
		}
	}
}

// Exact results from auction theory: with n textbook bidders the seller gets
// 100(n-1)/(n+1) and each bidder earns 100/(n(n+1)), whichever rule is used.
func TestTextbookBiddersMatchTheory(t *testing.T) {
	const auctions = 200000
	for _, rule := range []Rule{FirstPrice, SecondPrice} {
		for _, n := range []int{2, 4, 8} {
			tally := room(t, rule, 3, repeat(Textbook, n)...).RunMany(auctions)
			near(t, "price", tally.AveragePrice(), TextbookPrice(n), 0.25)
			near(t, "profit", tally.Seats[0].Profit/auctions, MaxValue/float64(n*(n+1)), 0.25)
			if tally.BestUse != auctions {
				t.Errorf("rule %d: only %d of %d items went to the bidder who valued them most", rule, tally.BestUse, auctions)
			}
		}
	}
}

// Nobody tells the learners the textbook answer. They should find it anyway.
func TestLearnersFindTheTextbookAnswer(t *testing.T) {
	for _, rule := range []Rule{FirstPrice, SecondPrice} {
		for n := MinBidders; n <= MaxBidders; n++ {
			for seed := range uint64(3) {
				r := room(t, rule, seed, repeat(Learner, n)...)
				r.RunMany(4000)
				total := 0.0
				for _, seat := range r.RunMany(1000).Seats {
					total += seat.Share()
				}
				near(t, "learned share", total/float64(n), TextbookShare(rule, n), 0.06)
			}
		}
	}
}

// Four rivals who bid half can be beaten for less than the textbook's 80%. Check
// the learner against the best share, found here by trying them all on fresh auctions.
func TestLearnerBeatsTheTextbookAgainstCheapRivals(t *testing.T) {
	earn := func(s float64) float64 {
		r, total := room(t, FirstPrice, 99, repeat(Half, 5)...), 0.0
		for range 100000 {
			values := r.Deal()
			bids := r.Bids(values)
			bids[0] = values[0] * s
			total += r.Settle(values, bids).Profit(0)
		}
		return total / 100000
	}
	best := 0.0
	for i := range shares {
		best = math.Max(best, earn(share(i)))
	}
	r := room(t, FirstPrice, 5, Learner, Half, Half, Half, Half)
	r.RunMany(5000)
	learned := earn(r.Bidders[0].Bid(FirstPrice, 1))
	near(t, "learned profit against best possible", learned, best, 0.3)
	if textbook := earn(0.8); learned < textbook+1 {
		t.Errorf("learner earns %.2f, no better than the textbook's %.2f", learned, textbook)
	}
}

func TestLearnerFollowsRivalsThatChange(t *testing.T) {
	r := room(t, FirstPrice, 2, Learner, Half, Half, Half, Half, Half)
	r.RunMany(4000)
	before := r.Bidders[0].Bid(FirstPrice, 1)
	for _, b := range r.Bidders[1:] {
		b.Kind = Honest
	}
	r.RunMany(4000)
	after := r.Bidders[0].Bid(FirstPrice, 1)
	near(t, "share against half-price bidders", before, 0.6, 0.08)
	near(t, "share against honest bidders", after, 5.0/6, 0.08)
}

func TestSameSeedSameAuctions(t *testing.T) {
	seats := []Kind{Learner, Learner, Honest}
	a := room(t, FirstPrice, 42, seats...).RunMany(500)
	b := room(t, FirstPrice, 42, seats...).RunMany(500)
	c := room(t, FirstPrice, 43, seats...).RunMany(500)
	if a.Prices != b.Prices || a.Prices == c.Prices {
		t.Errorf("prices %v, %v and %v: want the first two equal and the third different", a.Prices, b.Prices, c.Prices)
	}
}

func TestBadRooms(t *testing.T) {
	for name, c := range map[string]struct {
		rule  Rule
		seats []Kind
	}{
		"one bidder":   {FirstPrice, repeat(Honest, 1)},
		"nine bidders": {FirstPrice, repeat(Honest, 9)},
		"unknown kind": {FirstPrice, []Kind{Honest, kinds}},
		"unknown rule": {2, repeat(Honest, 2)},
	} {
		if _, err := NewRoom(c.rule, c.seats, 1); err == nil {
			t.Errorf("%s was accepted", name)
		}
	}
}

func TestGame(t *testing.T) {
	r := room(t, FirstPrice, 1, Learner, Honest, Half)
	r.RunMany(1000)
	before := *r.Bidders[0]
	g := NewGame(r, 1)
	if _, err := g.Play(10); err == nil {
		t.Error("a bid before the first deal was accepted")
	}
	for range 200 {
		value := g.Deal()
		if value != math.Trunc(value) || value < 1 || value > MaxValue {
			t.Fatalf("dealt a value of %v", value)
		}
		for _, bad := range []float64{-1, 201, math.NaN(), math.Inf(1)} {
			if _, err := g.Play(bad); err == nil {
				t.Errorf("a bid of %v was accepted", bad)
			}
		}
		// Bidding just what the replaced bidder would have bid must earn the same.
		round, err := g.Play(before.Bid(FirstPrice, value))
		if err != nil {
			t.Fatal(err)
		}
		if round.Bids[0] != round.ReplacedBid || round.Profit(0) != round.ReplacedProfit {
			t.Fatalf("same bid, different outcome: %+v", round)
		}
		if _, err := g.Play(10); err == nil {
			t.Fatal("the same item was sold twice")
		}
	}
	if *r.Bidders[0] != before {
		t.Error("playing changed the bidders in the room")
	}
}
