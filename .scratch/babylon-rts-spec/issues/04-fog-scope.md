# Fog of war scope

Type: grilling
Status: resolved

## Question

Should fog-of-war state be tracked per-faction (each faction sees its own visibility based on its own units), or is there a single shared fog for the human player only, with AI assumed omniscient?

## Answer

Per-faction fog. Each faction has its own visibility map based on its own units' positions — necessary so AI players only observe what they've actually scouted, and so spectator/replay views can show any faction's perspective.
