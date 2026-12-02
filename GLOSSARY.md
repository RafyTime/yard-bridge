# Yard Bridge

Yard Bridge is the local shedding card game this project aims to let friends play remotely. The couple's remembered variant is the starting point for its rules.

## Language

**Game**:
A continuing contest made up of rounds whose scores carry forward until play ends with a final winner or ranking. In a group game, some players may leave after losing while the others continue.

**Match**:
Another name for a game.

**Round**:
One deal of cards, ending when a player goes out or another selected ending condition occurs.

**Round event**:
The saved public record of one accepted move in a round, which every Seat sees the same way. Drawn cards and hands never appear in it. See [ADR 0002](docs/adr/0002-round-events.md).

**Batch**:
An ordered group of cards played together as one move.

**Batch mode**:
The Rules configuration setting for which cards may form a Batch: Single card, Same rank, or Match rank or suit. Players see it as "Card grouping".

**Finish**:
The move by which a player runs out of cards or declares a Bridge. The Round ends once that move's Pending effect resolves; a hand emptied on a 6 must cover it first.

**Finish bonus**:
The 20 points deducted from a player's Penalty points for each Jack ending the Finish that empties their hand.

**Bridge declaration**:
Ending a Round by finishing a batch with all four cards of an eligible rank, even if the declaring player still holds other cards.

**Penalty points**:
The net points assigned to a player's game score at the end of a round. A Finish bonus can make that round's net points negative. The accumulated score helps determine losses and ranking.

**Pending effect**:
The draw or skip from a played or opening special card, waiting on the next Seat. That player must resolve it before doing anything else: they accept it, or, under the cancellation Ace rule, cancel it with an Ace. It never carries into a later turn.

**Rules configuration**:
The selected values and optional rules that govern one game. A saved configuration can be reused for another game.

**Host**:
The player with authority to invite players, approve seats, and choose rules before the game starts. The creator holds this role first, but it can pass to another player.

**Seat**:
A player's place in a game, approved by the host and retained when that player reconnects.

**Player Profile**:
The username and avatar that represent a player across Games.

**Request code**:
A short code shown to the host and a requesting player while their pending Seat request has the same Player Profile as another, so the host can tell them apart.

**Score cutoff**:
The point total a player may reach exactly to reset their score; crossing it triggers the game's loss rule.

**Eliminated player**:
A player who crossed the score cutoff and left active play after the remaining players chose to continue the game.

**Removed player**:
A player the Host took out of an active Game, for example when real life interrupts the table. The Round in play stops and scores nothing, and the removed player is left unranked. A Host who removes their own Seat leaves the Game, and Host control passes to the longest-seated player still in play.

**Abandoned game**:
An unfinished Game that every player still in play agreed to end. It has no winner and no ranking.
