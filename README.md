# Gambit

Play chess in your browser against an engine written from scratch. The engine runs in a background thread, so the board stays smooth while it thinks.

```
python gambit.py               # http://127.0.0.1:8708
python gambit.py --selfcheck   # the engine's tests, through Node
```

## The engine (`static/engine.js`)

- **Board and moves:** a 0x88 board with full legal move generation, covering castling, en passant, promotions and pins. It is verified with **perft**, the standard test that counts every legal move sequence to a given depth. Its counts match the published numbers for five well-known positions, including the tricky "Kiwipete" (97,862 at depth 3) and 197,281 at depth 4 from the start.
- **Search:**
  - Alpha-beta with iterative deepening, a transposition table of a million entries using Zobrist hashing, and quiescence search, so it doesn't stop counting in the middle of a capture sequence.
  - Null-move pruning, late-move reductions, killer moves, history ordering, and check extensions.
  - Mate scores and repetition detection.
- **Evaluation:** material and piece-square tables, a king that becomes active in the endgame, passed, doubled and isolated pawns, and the bishop pair.
- **Speed:** about 1.2 million positions a second; depth 9 from the starting position in one second.
- **Rules:** checkmate, stalemate, threefold repetition, the 50-move rule and insufficient material all end the game correctly.

## The app

- **Moving:** click a piece to see its legal moves (dots for moves, rings for captures), then click the target, or drag and drop. Promotions offer a choice of piece.
- **Strength:**
  - Beginner and Casual search shallowly and make deliberate small mistakes.
  - Club searches 4 moves deep.
  - Strong and Maximum think for 1.5 and 4 seconds per move.
- **Evaluation bar and analysis:** the bar shows who's ahead. Below the move list you'll see the engine's score, how deep it searched and its expected line in normal chess notation.
- **Review:** click any move, or use the arrow keys, to step back through the game; "Back to the game" returns.
- **Controls:**
  - **Hint** (<kbd>H</kbd>) draws an arrow for the move Gambit would play.
  - **Undo** (<kbd>Ctrl</kbd>+<kbd>Z</kbd>) takes back your move and its reply.
  - **Flip** (<kbd>F</kbd>) turns the board.
- **Captured pieces and material:** shown next to each player, with the material lead.
- **Position and export:** start from any FEN position, and copy the game as PGN (paste it into Lichess or Chess.com to analyze) or copy the current FEN.
- **Saving:** the game in progress is kept in the browser, so a refresh doesn't lose it.

The piece set is drawn for Gambit as SVG. The piece-square tables come from Tomasz Michniewski's "Simplified Evaluation Function".

The server only serves files and listens on 127.0.0.1. Uses the Python standard library and plain JavaScript; the self-check needs Node.
