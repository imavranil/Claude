package auction

// Tally adds up what happened over a number of auctions.
type Tally struct {
	Auctions int
	Prices   float64 // total paid to the seller
	BestUse  int     // auctions won by the bidder who valued the item most
	Seats    []SeatTally
}

// SeatTally is one bidder's part of a Tally.
type SeatTally struct {
	Values, Bids, Profit float64 // totals
	Wins                 int
}

// RunMany holds count auctions and adds them up.
func (room *Room) RunMany(count int) Tally {
	t := Tally{Seats: make([]SeatTally, len(room.Bidders))}
	for range count {
		result := room.Run()
		t.Auctions++
		t.Prices += result.Price
		if result.BestUse() {
			t.BestUse++
		}
		for i := range t.Seats {
			t.Seats[i].Values += result.Values[i]
			t.Seats[i].Bids += result.Bids[i]
			t.Seats[i].Profit += result.Profit(i)
		}
		t.Seats[result.Winner].Wins++
	}
	return t
}

// AveragePrice is what the seller got per auction.
func (t Tally) AveragePrice() float64 { return t.Prices / float64(t.Auctions) }

// Share is how much of its value the bidder bid, on average.
func (s SeatTally) Share() float64 { return s.Bids / s.Values }
