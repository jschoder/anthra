# Faction model cardinality

Type: grilling
Status: resolved

## Question

Is there a fixed number of factions (player + 1 AI + neutral), or should the model support an arbitrary number of players/AI players?

## Answer

Model factions as a list, not fixed slots — arbitrary N factions. Supports player vs AI, AI vs AI (for training), multiple AI players, and neutral units without redesign later.
