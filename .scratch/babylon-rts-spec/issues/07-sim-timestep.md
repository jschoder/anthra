# Sim timestep model

Type: grilling
Status: resolved

## Question

For headless simulation, does time need to advance in fixed discrete ticks (deterministic, reproducible for AI training), with the renderer just sampling sim state — or can the sim run on continuous/variable timestep like a typical real-time render loop?

## Answer

Fixed discrete ticks, deterministic. The sim advances in fixed timesteps regardless of rendering framerate — essential for reproducible AI training runs, replay/debugging, and running many games fast without a display.
