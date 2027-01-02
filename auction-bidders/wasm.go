//go:build js && wasm

// In the browser, the same auctions are offered to the page as a few functions.
package main

import (
	"syscall/js"

	"auction-bidders/auction"
)

var (
	room *auction.Room
	game *auction.Game
)

func main() {
	js.Global().Set("auctions", map[string]any{
		"open": js.FuncOf(open),
		"run":  js.FuncOf(run),
		"sit":  js.FuncOf(sit),
		"deal": js.FuncOf(deal),
		"bid":  js.FuncOf(bid),
	})
	select {} // keep the functions alive
}

func failed(err error) any { return map[string]any{"error": err.Error()} }

// open(rule, kinds, seed) fills a new room with bidders.
func open(_ js.Value, args []js.Value) any {
	seats := make([]auction.Kind, args[1].Length())
	for i := range seats {
		seats[i] = auction.Kind(args[1].Index(i).Int())
	}
	opened, err := auction.NewRoom(auction.Rule(args[0].Int()), seats, uint64(args[2].Int()))
	if err != nil {
		return failed(err)
	}
	room, game = opened, nil
	rule, n := room.Rule, len(seats)
	return map[string]any{
		"textbookShare": auction.TextbookShare(rule, n),
		"textbookPrice": auction.TextbookPrice(n),
	}
}

// run(count) holds that many auctions and returns the totals.
func run(_ js.Value, args []js.Value) any {
	tally := room.RunMany(args[0].Int())
	seats := make([]any, len(tally.Seats))
	for i, s := range tally.Seats {
		seats[i] = map[string]any{"values": s.Values, "bids": s.Bids, "profit": s.Profit, "wins": s.Wins}
	}
	return map[string]any{"auctions": tally.Auctions, "prices": tally.Prices, "bestUse": tally.BestUse, "seats": seats}
}

// sit(seed) puts the person in the first seat.
func sit(_ js.Value, args []js.Value) any {
	game = auction.NewGame(room, uint64(args[0].Int()))
	return nil
}

// deal() returns what the next item is worth to the person.
func deal(js.Value, []js.Value) any { return game.Deal() }

// bid(amount) opens the bids.
func bid(_ js.Value, args []js.Value) any {
	round, err := game.Play(args[0].Float())
	if err != nil {
		return failed(err)
	}
	values, bids := make([]any, len(round.Values)), make([]any, len(round.Bids))
	for i := range values {
		values[i], bids[i] = round.Values[i], round.Bids[i]
	}
	return map[string]any{
		"values": values, "bids": bids, "winner": round.Winner, "price": round.Price, "profit": round.Profit(0),
		"replacedBid": round.ReplacedBid, "replacedProfit": round.ReplacedProfit,
	}
}
