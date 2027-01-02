//go:build !js

// Command auction-bidders runs the auctions in a terminal, or serves the browser page.
package main

import (
	"flag"
	"fmt"
	"os"
	"strings"

	"auction-bidders/auction"
)

const usage = `Usage:
  go run . [options]     hold auctions and show what each bidder learned
  go run . serve         build the browser page and serve it on your computer

Options:
`

// seatOrder is the order in which the bidders are listed.
var seatOrder = []auction.Kind{auction.Learner, auction.Textbook, auction.Honest, auction.Half}

func main() {
	var err error
	if len(os.Args) > 1 && os.Args[1] == "serve" {
		err = serve(os.Args[2:])
	} else {
		err = simulate(os.Args[1:])
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "Error:", err)
		os.Exit(1)
	}
}

func simulate(args []string) error {
	flags := flag.NewFlagSet("auction-bidders", flag.ExitOnError)
	flags.Usage = func() {
		fmt.Fprint(flags.Output(), usage)
		flags.PrintDefaults()
	}
	ruleName := flags.String("rule", "first", "`rule`: first (the winner pays its own bid) or second (pays the next highest bid)")
	counts := []*int{
		flags.Int("learners", 4, "how many bidders learn from experience"),
		flags.Int("textbook", 0, "how many bid by auction theory"),
		flags.Int("honest", 0, "how many bid exactly what the item is worth to them"),
		flags.Int("half", 0, "how many bid half of that"),
	}
	auctions := flags.Int("auctions", 5000, "how many auctions to hold")
	seed := flags.Uint64("seed", 1, "another seed gives other items")
	evaluate := flags.Bool("evaluate", false, "compare rooms full of learners with auction theory")
	flags.Parse(args)
	if flags.NArg() > 0 {
		return fmt.Errorf("did not understand %q (see -help)", flags.Arg(0))
	}
	if *evaluate {
		return compareWithTheory()
	}

	rules := map[string]auction.Rule{"first": auction.FirstPrice, "second": auction.SecondPrice}
	rule, ok := rules[*ruleName]
	if !ok {
		return fmt.Errorf("-rule must be first or second, not %q", *ruleName)
	}
	if *auctions < 1 {
		return fmt.Errorf("-auctions must be at least 1")
	}
	var seats []auction.Kind
	for i, kind := range seatOrder {
		if *counts[i] < 0 || *counts[i] > auction.MaxBidders {
			return fmt.Errorf("use 0 to %d of each kind of bidder", auction.MaxBidders)
		}
		for range *counts[i] {
			seats = append(seats, kind)
		}
	}
	room, err := auction.NewRoom(rule, seats, *seed)
	if err != nil {
		return err
	}
	report(room, seats, *auctions)
	return nil
}

func report(room *auction.Room, seats []auction.Kind, auctions int) {
	last := min(auctions, 1000)
	room.RunMany(auctions - last)
	tally := room.RunMany(last)
	n := len(seats)

	fmt.Printf("The last %d of %d auctions:\n\n", last, auctions)
	fmt.Println("bidder          bids (share of value)   won   profit per auction")
	for i, seat := range tally.Seats {
		fmt.Printf("%d %-12s  %20.0f%%  %3.0f%%  %19.2f\n", i+1, seats[i], 100*seat.Share(),
			100*float64(seat.Wins)/float64(last), seat.Profit/float64(last))
	}
	fmt.Printf("\nSeller gets %.2f per item. %.0f%% of items go to whoever values them most.\n",
		tally.AveragePrice(), 100*float64(tally.BestUse)/float64(last))
	fmt.Printf("If all %d bid by the textbook: %.0f%% of value, and the seller gets %.2f.\n",
		n, 100*auction.TextbookShare(room.Rule, n), auction.TextbookPrice(n))
}

func compareWithTheory() error {
	const rooms = 50
	fmt.Printf("%d rooms of learners for each line, the last 1000 of 5000 auctions\n", rooms)
	for _, rule := range []auction.Rule{auction.FirstPrice, auction.SecondPrice} {
		fmt.Printf("\n%s\n", []string{"Winner pays its own bid", "Winner pays the next highest bid"}[rule])
		fmt.Println("bidders   learned share   textbook   seller gets   textbook")
		for n := auction.MinBidders; n <= auction.MaxBidders; n++ {
			share, price := 0.0, 0.0
			for seed := range uint64(rooms) {
				room, err := auction.NewRoom(rule, make([]auction.Kind, n), seed) // kind 0 is Learner
				if err != nil {
					return err
				}
				room.RunMany(4000)
				tally := room.RunMany(1000)
				price += tally.AveragePrice() / rooms
				for _, seat := range tally.Seats {
					share += seat.Share() / float64(n*rooms)
				}
			}
			fmt.Println(strings.TrimRight(fmt.Sprintf("%7d   %12.1f%%   %7.1f%%   %11.1f   %8.1f",
				n, 100*share, 100*auction.TextbookShare(rule, n), price, auction.TextbookPrice(n)), " "))
		}
	}
	return nil
}
