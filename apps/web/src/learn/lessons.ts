/**
 * Poker school: lessons written for someone who has never played.
 * Original wording. Each lesson ends with a short quiz.
 */
export type Block =
  | { t: "p"; text: string }
  | { t: "list"; items: string[]; ordered?: boolean }
  | { t: "cards"; cards: string[]; caption: string; board?: string[] }
  | { t: "tip"; text: string }
  | { t: "example"; title: string; lines: string[] }
  | { t: "streets" }
  | { t: "rankings" }
  | { t: "positions" };

export interface Question {
  q: string;
  cards?: string[];
  board?: string[];
  options: string[];
  answer: number;
  why: string;
}

export interface Lesson {
  id: string;
  unit: string;
  title: string;
  minutes: number;
  summary: string;
  blocks: Block[];
  quiz: Question[];
}

export const LESSONS: Lesson[] = [
  {
    id: "what-is-poker",
    unit: "1. The basics",
    title: "What is poker?",
    minutes: 3,
    summary: "The goal of the game, chips, the pot, and why Texas Hold'em.",
    blocks: [
      { t: "p", text: "Poker is a card game where players bet on who has the best hand. The chips everyone bets go into the middle of the table. That pile is called the pot." },
      { t: "p", text: "You win the pot in one of two ways:" },
      { t: "list", items: ["Have the best hand when the cards are shown at the end (the showdown).", "Make a bet that nobody else is willing to match, so everyone else gives up (folds). You win without showing your cards."] },
      { t: "p", text: "That second way is why poker is more than luck. You can win with weak cards, and lose with strong ones, depending on the decisions you and everyone else make." },
      { t: "tip", text: "One hand is one deal of the cards, from shuffling to someone winning the pot. A game night is many hands in a row." },
      { t: "p", text: "There are many kinds of poker. These lessons teach Texas Hold'em, the most popular one. Almost every home game, casino and TV broadcast uses it, and once you know it, other games are easy to pick up." },
      { t: "p", text: "In Hold'em, every player gets two private cards. Then five shared cards are dealt face up in the middle for everyone to use. Your hand is the best five cards you can make from your two cards plus those five." },
      { t: "cards", cards: ["Ah", "Kh"], board: ["Qh", "Jh", "7c", "Th", "2s"], caption: "Your two cards (left) plus the five shared cards. Ace, King, Queen, Jack, Ten of hearts is a royal flush, the best hand possible." },
      { t: "p", text: "Chips stand for points or money. In a home game everyone usually buys chips at the start (the buy-in) and swaps them back for cash at the end. Stacks keeps track of that for you." },
    ],
    quiz: [
      { q: "What is the pot?", options: ["The chips each player has left", "All the chips bet so far in a hand", "The deck of cards", "The money the host keeps"], answer: 1, why: "The pot is everything bet in the current hand. The winner of the hand takes it." },
      { q: "Which of these is a way to win a pot?", options: ["Only by having the best hand", "By making everyone else fold", "By having the most chips", "By being the dealer"], answer: 1, why: "If everyone else folds, you win straight away without showing your cards. Otherwise the best hand at the showdown wins." },
      { q: "In Texas Hold'em, how many private cards does each player get?", options: ["1", "2", "4", "5"], answer: 1, why: "Two private cards (hole cards), plus five shared cards in the middle." },
    ],
  },
  {
    id: "hand-rankings",
    unit: "1. The basics",
    title: "Hand rankings",
    minutes: 5,
    summary: "The ten kinds of hand, from best to worst. Memorize this one.",
    blocks: [
      { t: "p", text: "Every poker hand is exactly five cards. The kind of hand decides who wins. Here they are from best to worst. The rarer a hand is, the higher it ranks." },
      { t: "rankings" },
      { t: "tip", text: "A flush beats a straight, and a full house beats a flush. Beginners mix these up more than anything else." },
      { t: "p", text: "Suits are all equal in Hold'em. Hearts don't beat spades. A suit only matters for making a flush." },
      { t: "p", text: "The ace is special: it can be the highest card (10-J-Q-K-A) or the lowest (A-2-3-4-5, called a wheel). It can't wrap around, so Q-K-A-2-3 is not a straight." },
    ],
    quiz: [
      { q: "Which hand is better?", options: ["Flush", "Straight"], answer: 0, why: "A flush (five of one suit) ranks above a straight (five in a row)." },
      { q: "Which hand is better?", options: ["Three of a kind", "Two pair"], answer: 0, why: "Three of a kind beats two pair." },
      { q: "Is Q-K-A-2-3 a straight?", options: ["Yes", "No"], answer: 1, why: "The ace can be high or low, but a straight can't wrap around from ace back to two." },
      { q: "What do you call 5-5-5-9-9?", cards: ["5c", "5d", "5h", "9s", "9c"], options: ["Two pair", "Full house", "Three of a kind", "Four of a kind"], answer: 1, why: "Three of one rank plus a pair of another is a full house (fives full of nines)." },
    ],
  },
  {
    id: "how-a-hand-plays",
    unit: "1. The basics",
    title: "How a hand plays out",
    minutes: 5,
    summary: "The dealer button, blinds, and the four rounds of betting.",
    blocks: [
      { t: "p", text: "A round disc called the dealer button sits in front of one player. It moves one seat to the left after every hand, so everyone takes turns being \"on the button\". In a home game the person on the button often deals, but the button matters even if one person deals every hand: it decides who acts first." },
      { t: "p", text: "Before any cards are dealt, the two players to the left of the button put in forced bets called blinds. The small blind is usually half the big blind. Blinds make sure there's always something to play for." },
      { t: "p", text: "Then every hand follows the same steps:" },
      { t: "streets" },
      { t: "p", text: "Each of the four stages (preflop, flop, turn, river) has a round of betting. Betting always moves clockwise, to the left." },
      { t: "p", text: "If at any point everyone but one player folds, the hand ends right there and that player wins the pot. Only if two or more players are still in after the river do you go to the showdown." },
      { t: "tip", text: "Before dealing the flop, turn and river, the dealer discards one card face down. This \"burn card\" stops anyone from seeing the next card by accident. Stacks' practice table skips it since there's no physical deck." },
    ],
    quiz: [
      { q: "How many shared cards come on the flop?", options: ["1", "2", "3", "5"], answer: 2, why: "The flop is three cards at once. The turn and river are one card each." },
      { q: "Which comes right after the flop?", options: ["River", "Turn", "Showdown", "Preflop"], answer: 1, why: "Preflop, flop, turn, river, then showdown." },
      { q: "Who posts the big blind?", options: ["The dealer", "The player directly left of the button", "The second player left of the button", "Whoever won the last hand"], answer: 2, why: "Small blind is directly left of the button; big blind is the next seat." },
      { q: "When does the hand go to a showdown?", options: ["Every hand", "When two or more players are left after the river betting", "When someone goes all-in", "Only if the dealer says so"], answer: 1, why: "If everyone else folds earlier, the last player wins without a showdown." },
    ],
  },
  {
    id: "betting-actions",
    unit: "2. Betting",
    title: "Your options: check, bet, call, raise, fold",
    minutes: 5,
    summary: "What you can do when it's your turn, and when each move is allowed.",
    blocks: [
      { t: "p", text: "When it's your turn, what you can do depends on whether someone has already bet in this round." },
      { t: "example", title: "If nobody has bet yet", lines: ["Check: pass without betting. You stay in the hand. If everyone checks, the round ends.", "Bet: put chips in. Now everyone else has to match it, raise, or fold."] },
      { t: "example", title: "If someone has bet", lines: ["Call: match the bet to stay in.", "Raise: match the bet and add more. Everyone else now has to match the new amount.", "Fold: throw your cards away. You're out of this hand and lose what you've already put in."] },
      { t: "p", text: "All-in means putting in every chip you have in front of you. You can always go all-in, even if it's less than the bet you're facing." },
      { t: "p", text: "A betting round ends when everyone still in the hand has either put in the same amount or gone all-in, and everyone has had a chance to act." },
      { t: "tip", text: "Never fold when you could check for free. Folding gives up your chance to win and saves you nothing." },
      { t: "p", text: "Preflop is a little different: the big blind already counts as a bet. Players have to call it, raise or fold. If everyone just calls, the big blind gets an \"option\": they can check (since their blind already matches) or raise." },
    ],
    quiz: [
      { q: "Nobody has bet on the turn yet. Which can you do?", options: ["Call", "Check", "Raise", "Re-raise"], answer: 1, why: "With no bet to match, you can check or bet. Calling and raising need a bet first." },
      { q: "Someone bets 10. You want to stay in but not add more. You…", options: ["Check", "Call", "Raise", "Fold"], answer: 1, why: "Calling matches the bet exactly." },
      { q: "What happens to the chips you already put in if you fold?", options: ["You get them back", "They stay in the pot", "They go to the dealer", "They're split"], answer: 1, why: "Chips in the pot stay there. Folding only stops you from losing more." },
      { q: "Everyone calls the big blind preflop. The big blind may…", options: ["Only fold", "Check or raise", "Only call", "Must go all-in"], answer: 1, why: "That's the big blind's option: their blind already matches, so they can check or raise." },
    ],
  },
  {
    id: "positions",
    unit: "2. Betting",
    title: "Seats and position",
    minutes: 4,
    summary: "Who acts first, and why acting last is an advantage.",
    blocks: [
      { t: "p", text: "Your seat relative to the dealer button is your position. It decides when you act." },
      { t: "positions" },
      { t: "p", text: "Preflop, the first player to act is the one left of the big blind (\"under the gun\"). The big blind acts last." },
      { t: "p", text: "After the flop, the first player still in the hand to the left of the button acts first, and the button acts last." },
      { t: "p", text: "Acting last is a big advantage: you see what everyone else did before you decide. That's why good players play more hands from late position (the button and the seat before it, the cutoff) and fewer from early position." },
      { t: "tip", text: "Heads-up (just two players), the button posts the small blind and acts first before the flop, then last after the flop." },
    ],
    quiz: [
      { q: "Who acts first before the flop at a full table?", options: ["The button", "The small blind", "The player left of the big blind", "The big blind"], answer: 2, why: "That seat is called under the gun." },
      { q: "Who acts last after the flop?", options: ["The button (or the closest player to its right still in the hand)", "The small blind", "Under the gun", "Whoever bet last"], answer: 0, why: "After the flop, action starts left of the button, so the button acts last." },
      { q: "Why is late position good?", options: ["You get better cards", "You see everyone else act before you decide", "You pay fewer blinds", "You win ties"], answer: 1, why: "More information means better decisions." },
    ],
  },
  {
    id: "bet-sizes-and-limits",
    unit: "2. Betting",
    title: "How much can you bet?",
    minutes: 5,
    summary: "No-limit, pot-limit, fixed-limit, the minimum raise, and table-talk rules.",
    blocks: [
      { t: "p", text: "The betting structure sets how much you can bet. Most home games play no-limit." },
      { t: "list", items: ["No-limit: bet any amount from the minimum up to all your chips.", "Pot-limit: the most you can bet is the size of the pot.", "Fixed-limit: bets and raises are set amounts (for example 2 before the turn, 4 after)."] },
      { t: "p", text: "The minimum bet is the big blind. A raise has to be at least as big as the last bet or raise in that round." },
      { t: "example", title: "Minimum raise example (blinds 1/2)", lines: ["Ana bets 6. That's a bet of 6.", "Ben raises to 14: 6 to match, plus 8 more. The raise size is now 8.", "Chloe wants to re-raise. The least she can make it is 14 + 8 = 22."] },
      { t: "p", text: "An all-in that's smaller than a full raise doesn't reopen the betting for players who have already acted. They can call or fold, but not raise again." },
      { t: "p", text: "A few table rules that stop arguments:" },
      { t: "list", items: ["Say it out loud. A clear verbal declaration (\"raise to 20\") is binding.", "No string bets: putting in a call and then reaching back for more chips counts as a call unless you said \"raise\" first.", "One chip rule: putting in a single oversized chip without saying anything is a call, not a raise.", "Act in turn. Acting before it's your turn isn't fair to the players before you."] },
    ],
    quiz: [
      { q: "Blinds are 1/2. Someone bets 10 and the next player raises to 25. What's the smallest re-raise?", options: ["30", "35", "40", "50"], answer: 2, why: "The last raise was 15 (from 10 to 25). The next raise must be at least 15 more: 25 + 15 = 40." },
      { q: "You drop one 100 chip into the pot facing a 20 bet, without saying anything. That's…", options: ["A raise to 100", "A call", "Not allowed", "A fold"], answer: 1, why: "One chip rule: a single oversized chip without a declaration is a call." },
      { q: "In pot-limit, the most you can bet is…", options: ["All your chips", "The big blind", "The size of the pot", "Double the last bet"], answer: 2, why: "That's what pot-limit means." },
    ],
  },
  {
    id: "showdown",
    unit: "3. Winning hands",
    title: "The showdown",
    minutes: 4,
    summary: "Who shows first, best five of seven, and \"cards speak\".",
    blocks: [
      { t: "p", text: "If two or more players are still in after the river betting, they show their cards. The best five-card hand wins the whole pot." },
      { t: "p", text: "You make your best five cards from any combination of your two cards and the five on the board. You can use both of your cards, one, or even none." },
      { t: "cards", cards: ["2c", "3d"], board: ["Ah", "Kh", "Qh", "Jh", "Th"], caption: "The board is a royal flush. Everyone still in uses it, so they all split the pot. This is called playing the board." },
      { t: "list", items: ["Who shows first: the last player to bet or raise on the river. If everyone checked, the first player left of the button shows first.", "Cards speak: your hand is whatever your cards make, even if you announced it wrong. Always turn both cards face up and let the table read them.", "Throwing your cards away face down at the showdown gives up the pot, even if you would have won."] },
      { t: "tip", text: "In a friendly home game, showing your hand quickly when you think you've won is good manners. Taking your time to reveal a winner on purpose is called slow-rolling, and people hate it." },
    ],
    quiz: [
      { q: "How many of your own cards must you use?", options: ["Exactly two", "At least one", "Any number, zero to two", "Exactly one"], answer: 2, why: "In Hold'em you can use both, one, or none of your cards." },
      { q: "Everyone checked the river. Who shows first?", options: ["The button", "First player still in to the left of the button", "Whoever has the most chips", "The last caller"], answer: 1, why: "With no river bet, the order starts left of the button." },
      { q: "You say \"I have a pair\" but your cards actually make a straight. You…", options: ["Have a pair", "Have a straight", "Lose the pot", "Split the pot"], answer: 1, why: "Cards speak. Your actual cards decide the hand." },
    ],
  },
  {
    id: "kickers-and-ties",
    unit: "3. Winning hands",
    title: "Kickers, ties and split pots",
    minutes: 5,
    summary: "What happens when two players have the same kind of hand.",
    blocks: [
      { t: "p", text: "When two players have the same kind of hand, you compare the cards inside it, highest first." },
      { t: "example", title: "Same pair, different kicker", lines: ["Board: K♠ 9♦ 6♣ 3♥ 2♠", "You: K♥ Q♣ → pair of kings, then Q, 9, 6", "Opponent: K♦ J♠ → pair of kings, then J, 9, 6", "You win: your queen beats their jack. The side card is called a kicker."] },
      { t: "p", text: "Only five cards count. If the best five are the same for both players, it's a tie and the pot is split evenly." },
      { t: "example", title: "When the kicker doesn't play", lines: ["Board: A♠ A♦ K♣ K♥ Q♠", "You: J♥ 2♣ → A A K K Q", "Opponent: 9♠ 3♦ → A A K K Q", "Split pot. Both of you use the board's queen as the fifth card, so your jack doesn't count."] },
      { t: "list", items: ["Straights compare by their top card. A 6-high straight beats a 5-high one (A-2-3-4-5).", "Flushes compare highest card first, then the next, and so on.", "Full houses compare the three of a kind first, then the pair.", "If a pot can't be split evenly, the odd chip goes to the first winner left of the button."] },
    ],
    quiz: [
      { q: "Board: Q 8 5 4 2 (no flush). You have A-Q, they have K-Q. Who wins?", board: ["Qs", "8d", "5c", "4h", "2s"], options: ["You (ace kicker)", "Them (king kicker)", "Split pot"], answer: 0, why: "Both have a pair of queens. Your ace kicker beats their king." },
      { q: "Board: 7 7 7 7 A. You have K-Q, they have 3-2. Who wins?", board: ["7s", "7d", "7c", "7h", "As"], options: ["You", "Them", "Split pot"], answer: 2, why: "Both play four sevens with the board's ace. Nobody's own cards beat the ace." },
      { q: "Which straight wins: 2-3-4-5-6 or A-2-3-4-5?", options: ["2-3-4-5-6", "A-2-3-4-5", "They tie"], answer: 0, why: "The wheel (A-2-3-4-5) is the lowest straight. Its top card is the five." },
    ],
  },
  {
    id: "all-in-and-side-pots",
    unit: "3. Winning hands",
    title: "All-in and side pots",
    minutes: 6,
    summary: "Table stakes, and how the pot splits when someone runs out of chips.",
    blocks: [
      { t: "p", text: "You can only bet the chips in front of you when the hand starts (\"table stakes\"). You can't reach into your wallet mid-hand, and nobody can force you out by betting more than you have. You can always go all-in for what you've got." },
      { t: "p", text: "If you're all-in for less than others bet, you can only win as much from each player as you put in yourself. The extra chips go into a side pot that only the bigger stacks can win." },
      { t: "example", title: "Worked example", lines: ["Ana goes all-in for 20. Ben and Chloe each call with 50.", "Main pot: 20 from each player = 60. All three can win it.", "Side pot: the other 30 from Ben and 30 from Chloe = 60. Only Ben and Chloe can win it.", "Showdown: Ana has the best hand, Ben second. Ana wins the main pot (60), Ben wins the side pot (60)."] },
      { t: "tip", text: "Settle side pots from the last one created to the first: compare the players in the side pot first, then everyone for the main pot. Stacks' practice table does this for you." },
      { t: "p", text: "If someone bets more than anyone can call, the extra that nobody matched goes straight back to them. It's called an uncalled bet." },
    ],
    quiz: [
      { q: "Ana is all-in for 30. Ben and Chloe each put in 100. How big is the main pot?", options: ["30", "90", "230", "200"], answer: 1, why: "Everyone can be matched up to Ana's 30: 30 × 3 = 90." },
      { q: "In that hand, how big is the side pot?", options: ["70", "140", "200", "100"], answer: 1, why: "Ben and Chloe each have 70 more in: 70 + 70 = 140." },
      { q: "Ana has the best hand. What does she win?", options: ["Everything", "Only the main pot", "Only the side pot", "Nothing"], answer: 1, why: "She can only win what she could match. The side pot goes to the better of Ben and Chloe." },
    ],
  },
  {
    id: "starting-hands",
    unit: "4. Playing well",
    title: "Which hands to play",
    minutes: 6,
    summary: "Why folding most hands is normal, and what makes a starting hand good.",
    blocks: [
      { t: "p", text: "The most common beginner mistake is playing too many hands. Good players fold most of their hands before the flop, often three out of four." },
      { t: "p", text: "What makes two cards strong:" },
      { t: "list", items: ["High cards. A-K, A-Q, K-Q make top pairs that win at showdown.", "Pairs. Any pair is a made hand already; big pairs (10-10 and up) are strong.", "Suited cards (same suit) can make flushes. That adds a little, not a lot.", "Connected cards (like 9-8) can make straights. Also a small bonus."] },
      { t: "cards", cards: ["As", "Ad"], caption: "Pocket aces: the best starting hand. Against one random hand it wins about 85% of the time." },
      { t: "cards", cards: ["7c", "2d"], caption: "7-2 offsuit: the worst starting hand. Low, unconnected, different suits." },
      { t: "p", text: "Position changes things. Play only strong hands from early seats (many players still to act behind you). From the button you can play more, because you act last for the rest of the hand." },
      { t: "p", text: "The Chen formula is a simple way to score starting hands. Stacks' trainer uses it for preflop drills:" },
      { t: "list", items: ["Score your highest card: A = 10, K = 8, Q = 7, J = 6, others half their value.", "Pairs: double it (minimum 5).", "Suited: +2.", "Gaps between the cards: 1 gap −1, 2 gaps −2, 3 gaps −4, more −5.", "Both cards below a queen and connected or one gap: +1. Round up."] },
      { t: "tip", text: "A beginner guide to raise first in: early position 9+, middle 8+, late 6+, small blind 7+. Fold the rest when nobody has raised before you." },
    ],
    quiz: [
      { q: "Which is the stronger starting hand?", options: ["A-K suited", "7-6 suited"], answer: 0, why: "High cards make strong top pairs. A-K suited scores 12 on the Chen scale; 7-6 suited scores 7." },
      { q: "You're first to act at a full table with J-8 offsuit. Usually you…", cards: ["Js", "8d"], options: ["Raise", "Fold", "Go all-in"], answer: 1, why: "J-8 offsuit scores 4 on the Chen scale, well below the 9 you want from early position." },
      { q: "About how often should a careful beginner fold before the flop?", options: ["Almost never", "About a quarter of hands", "Most hands", "Only with 7-2"], answer: 2, why: "Most starting hands lose money. Folding them is normal." },
    ],
  },
  {
    id: "outs-and-odds",
    unit: "4. Playing well",
    title: "Outs, odds and pot odds",
    minutes: 7,
    summary: "The simple math behind calling or folding.",
    blocks: [
      { t: "p", text: "Outs are the cards left in the deck that would improve your hand to a likely winner." },
      { t: "cards", cards: ["Ah", "Kh"], board: ["7h", "2h", "Jc"], caption: "Flush draw: 13 hearts minus the 4 you can see = 9 outs." },
      { t: "list", items: ["Flush draw: 9 outs", "Open-ended straight draw (like 9-8 on a 7-6-2 flop): 8 outs", "Gutshot straight draw (needs one card in the middle): 4 outs", "Flush draw plus open-ended straight draw: 15 outs"] },
      { t: "p", text: "Rule of 4 and 2: multiply your outs by 4 on the flop if you'll see both the turn and river, or by 2 if one card is left to come. That's roughly your chance in percent." },
      { t: "example", title: "Flush draw on the flop", lines: ["9 outs × 4 ≈ 36% to hit by the river (exactly 35%).", "9 outs × 2 ≈ 18% to hit on the next card (exactly 19%)."] },
      { t: "p", text: "Pot odds compare what you must pay with what you could win. Call when your chance of winning is bigger than the share of the final pot you're putting in." },
      { t: "example", title: "Should you call?", lines: ["Pot is 80. Your opponent bets 20. The pot is now 100, and you must call 20.", "If you call, the pot will be 120. You're paying 20 of 120 = 17%.", "With a flush draw and one card to come (≈19%), calling is fine.", "If they bet 80 instead: you'd pay 80 of 240 = 33%. 19% isn't enough. Fold."] },
      { t: "tip", text: "You don't need exact math at the table. \"Am I getting a good price?\" gets you most of the way. The trainer's pot-odds drills build the habit." },
    ],
    quiz: [
      { q: "You have four hearts after the flop. How many outs for a flush?", options: ["4", "8", "9", "13"], answer: 2, why: "13 hearts in the deck minus the 4 you can see = 9." },
      { q: "8 outs on the flop with two cards to come is about…", options: ["8%", "16%", "32%", "50%"], answer: 2, why: "Rule of 4: 8 × 4 ≈ 32% (exactly 31.5%)." },
      { q: "Pot 60, opponent bets 20, you call 20. What share of the final pot did you pay?", options: ["20%", "25%", "33%", "50%"], answer: 0, why: "Final pot = 60 + 20 + 20 = 100. You paid 20 of 100 = 20%." },
    ],
  },
  {
    id: "bluffing-and-reading",
    unit: "4. Playing well",
    title: "Bluffing, value and reading players",
    minutes: 5,
    summary: "Why you bet, and the beginner-friendly way to bluff.",
    blocks: [
      { t: "p", text: "Every bet has one of two jobs:" },
      { t: "list", items: ["Value: you think you have the best hand and want worse hands to call.", "Bluff: you probably don't have the best hand, but you want better hands to fold."] },
      { t: "p", text: "If a bet does neither (only better hands call and only worse hands fold) it's usually a bad bet. Check instead." },
      { t: "p", text: "Beginners bluff too much against players who never fold. In most home games, the winning plan is simple: bet your good hands, check or fold your weak ones, and bluff rarely." },
      { t: "p", text: "Good bluffs tell a believable story. If you raised before the flop and an ace comes, a bet looks like you have an ace. Bluffing three players at once rarely works; one opponent is much better." },
      { t: "p", text: "Reading players is mostly about patterns, not twitches. Notice who plays every hand, who only bets with strong cards, and who can't fold. Adjust: value bet the callers more, bluff the careful players a little more." },
      { t: "tip", text: "Semi-bluff: betting with a draw (like a flush draw). You can win right away if they fold, and you can still hit your card if they call." },
    ],
    quiz: [
      { q: "You have the best hand and want to win more. That bet is a…", options: ["Bluff", "Value bet", "Check-raise", "String bet"], answer: 1, why: "Betting to get called by worse hands is value betting." },
      { q: "Against a player who calls every bet, you should…", options: ["Bluff more", "Bluff less and value bet more", "Never bet", "Always go all-in"], answer: 1, why: "Bluffs only work if people fold. Callers pay off your good hands." },
      { q: "Betting a flush draw on the flop is called a…", options: ["Semi-bluff", "Slow-roll", "Straddle", "Muck"], answer: 0, why: "It can win now (they fold) or later (you hit)." },
    ],
  },
  {
    id: "etiquette",
    unit: "5. At the table",
    title: "Table manners",
    minutes: 4,
    summary: "The unwritten rules that keep a home game fun.",
    blocks: [
      { t: "list", items: [
        "Act in turn, and pay attention so others aren't waiting on you.",
        "Keep your cards on the table and in view. Put a chip or small object on them so they don't get mixed up with folded cards.",
        "Don't splash the pot: slide bets in front of you so everyone can count them.",
        "Don't talk about a hand while it's being played, especially one you folded. \"I folded the seven!\" changes how others play.",
        "Don't show your cards to one player only. If you show one person, everyone can ask to see.",
        "No slow-rolling. If you know you've won, show it.",
        "Keep your chips stacked neatly so others can see roughly how many you have; your biggest chips should be visible.",
        "Win and lose politely. No coaching others mid-hand, no gloating.",
      ] },
      { t: "p", text: "Common home-game rules to agree on before you start: the buy-in and rebuy limits, what each chip is worth, when the last hand is, and how people settle up. Stacks keeps the ledger so nobody has to remember who bought in twice." },
    ],
    quiz: [
      { q: "You folded and the hand is still going. Should you tell the table what you folded?", options: ["Yes, it's interesting", "No, wait until the hand is over", "Only if asked"], answer: 1, why: "Talking about folded cards affects the players still in the hand." },
      { q: "\"Splashing the pot\" means…", options: ["Winning a big pot", "Throwing chips into the middle so they mix", "Folding loudly", "Dealing too fast"], answer: 1, why: "Put bets in front of you so they can be counted." },
    ],
  },
  {
    id: "home-game",
    unit: "5. At the table",
    title: "Running a home game",
    minutes: 5,
    summary: "Buy-ins, chips, the bank, and settling up fairly.",
    blocks: [
      { t: "p", text: "A cash game is the usual home-game format: chips are worth real money, you can join or leave whenever, and you can rebuy if you run out." },
      { t: "list", items: [
        "Agree on stakes that are comfortable for everyone. Blinds of 0.25/0.50 with a $20 buy-in is a common friendly game.",
        "Chip values: for example white 25¢, red $1, green $5. A $20 buy-in might be 20 white, 10 red, 1 green.",
        "Someone acts as the bank: hands out chips for buy-ins and counts them at the end. In Stacks, anyone can log a buy-in, rebuy or cash-out, and the log shows who did what.",
        "At the end, count each player's chips and log their cash-out. The total cashed out should equal the total bought in. If it doesn't, recount before choosing how to split the difference.",
        "Settle up: Stacks works out who pays whom, either the fewest payments, everyone through one banker, or a running tab you settle monthly.",
      ] },
      { t: "p", text: "A tournament is the other format: everyone pays the same entry, gets the same chips, blinds go up over time, and players are knocked out until one has all the chips. Prizes are paid to the top finishers. Stacks focuses on cash games." },
      { t: "tip", text: "Keep it fun: set a limit before you sit down and stick to it. Never play with money you need, and never chase losses. If poker stops being fun, take a break. Ontario: ConnexOntario 1-866-531-2600. Elsewhere in Canada call 811. US: 1-800-GAMBLER." },
    ],
    quiz: [
      { q: "Total bought in is $120, total cashed out is $115. What should you do first?", options: ["Ignore it", "Recount the chips", "Make the host pay", "Split it among winners"], answer: 1, why: "Most differences are counting mistakes. Only split or assign a gap after a recount." },
      { q: "In a cash game, can you rebuy after losing your chips?", options: ["Yes, usually", "Never", "Only the host can", "Only in tournaments"], answer: 0, why: "Rebuys are normal in cash games (within whatever limit your group agrees)." },
    ],
  },
  {
    id: "other-games",
    unit: "5. At the table",
    title: "Other games you'll meet",
    minutes: 4,
    summary: "Omaha, stud, and dealer's-choice basics.",
    blocks: [
      { t: "p", text: "Once you know Hold'em, these are the games most likely to show up on a dealer's-choice night." },
      { t: "example", title: "Omaha (Pot-Limit Omaha, PLO)", lines: ["Same flop, turn, river and betting as Hold'em, usually pot-limit.", "Each player gets four hole cards.", "The catch: you must use exactly two of your cards and exactly three from the board. No more, no less.", "Hands are much stronger on average, so a straight or flush often isn't enough."] },
      { t: "cards", cards: ["Ah", "Kd", "7c", "2s"], board: ["Qh", "Jh", "Th", "5h", "3c"], caption: "Omaha: this player has only one heart (A♥), so no flush. With A-K they make the nut straight: A-K-Q-J-10." },
      { t: "example", title: "Seven-card stud", lines: ["No shared cards. Each player gets seven cards over several rounds: some face down, some face up.", "Best five of your seven wins. No blinds; usually an ante and a forced \"bring-in\".", "Watching the up-cards (what's already gone) is the key skill."] },
      { t: "p", text: "Before dealing any unfamiliar game, the dealer should explain the rules and the betting structure. If anyone's unsure, it's fine to ask." },
    ],
    quiz: [
      { q: "In Omaha, how many of your hole cards must you use?", options: ["Any number", "Exactly one", "Exactly two", "All four"], answer: 2, why: "Exactly two from your hand and exactly three from the board." },
      { q: "Omaha: you have one heart in your hand and there are four hearts on the board. Do you have a flush?", options: ["Yes", "No"], answer: 1, why: "You need two hearts from your hand plus three from the board." },
    ],
  },
];

export const GLOSSARY: [string, string][] = [
  ["All-in", "Betting every chip you have in front of you."],
  ["Ante", "A small forced bet everyone puts in before a hand, used in some games and tournaments."],
  ["Big blind", "The larger forced bet, posted two seats left of the button. Also the minimum bet."],
  ["Board", "The shared face-up cards in the middle."],
  ["Bluff", "Betting or raising with a weak hand to make better hands fold."],
  ["Burn card", "A card the dealer discards face down before the flop, turn and river."],
  ["Button", "The dealer marker. It moves left each hand and decides who acts first."],
  ["Buy-in", "The chips (and money) you start with. A rebuy is buying more after losing them."],
  ["Call", "Matching the current bet."],
  ["Check", "Passing without betting, only allowed when nobody has bet in the round."],
  ["Check-raise", "Checking, then raising after someone else bets."],
  ["Cutoff", "The seat directly right of the button."],
  ["Draw", "A hand that needs more cards to become strong, like four to a flush."],
  ["Equity", "Your share of the pot on average: the chance your hand wins (counting ties as part-wins)."],
  ["Flop", "The first three shared cards, dealt together."],
  ["Fold", "Giving up your hand and any chance at the pot."],
  ["Gutshot", "A straight draw that needs one specific rank in the middle, like 5-6-8-9 needing a 7 (4 outs)."],
  ["Heads-up", "Only two players in a hand or at the table."],
  ["Hole cards", "Your private face-down cards."],
  ["Kicker", "A side card that breaks ties between hands of the same kind."],
  ["Limp", "Calling the big blind preflop instead of raising."],
  ["Muck", "The pile of folded cards. Mucking your hand means folding it or throwing it away unseen."],
  ["Nuts", "The best possible hand given the board."],
  ["Offsuit", "Two hole cards of different suits (\"o\" as in AKo)."],
  ["Open-ended", "A straight draw that can complete at either end, like 6-7-8-9 (8 outs)."],
  ["Outs", "Cards that would improve your hand to a likely winner."],
  ["Pocket pair", "Two hole cards of the same rank."],
  ["Position", "Where you sit relative to the button; acting later is an advantage."],
  ["Pot odds", "The cost of a call compared with the size of the pot you could win."],
  ["Preflop", "The betting round after hole cards are dealt, before the flop."],
  ["Raise", "Matching the current bet and adding more."],
  ["River", "The fifth and last shared card."],
  ["Semi-bluff", "Betting with a draw: you may win now if they fold, or later if you hit."],
  ["Showdown", "Revealing hands at the end to see who wins."],
  ["Side pot", "A separate pot created when a player is all-in for less than others bet."],
  ["Slow-roll", "Deliberately taking a long time to show a winning hand. Bad manners."],
  ["Small blind", "The smaller forced bet, posted directly left of the button."],
  ["Split pot", "When tied hands share the pot."],
  ["String bet", "Putting in chips in more than one motion without saying \"raise\"; counts as a call."],
  ["Suited", "Two hole cards of the same suit (\"s\" as in AKs)."],
  ["Table stakes", "You can only bet the chips in front of you at the start of the hand."],
  ["Tilt", "Playing worse because you're upset or frustrated."],
  ["Turn", "The fourth shared card."],
  ["Under the gun", "The first player to act preflop, left of the big blind."],
  ["Value bet", "A bet made hoping a worse hand calls."],
  ["Wheel", "The lowest straight: A-2-3-4-5."],
];
