# Cymatics

**Live app: https://mrgehlot.github.io/cymatics/**

A physically based Chladni plate in the browser. Sprinkle sand on a vibrating metal plate, drive it with a tone, your microphone or an audio file, and watch the sand gather on the plate's nodal lines.

![Chladni figures on a square plate](docs/preview.png)

## What you can do

- **Tone generator.** Pick any frequency from 20 Hz to 6 kHz, nudge it by 1 Hz, 10 Hz or an octave, or let it sweep slowly. Sine, triangle, square and saw waves drive the plate with their real harmonics. You hear the tone you pick (it starts on your first click, as browsers require), and it follows the slider, the nudges, the resonance list and the sweep.
- **Microphone.** Hum, sing, whistle or play an instrument and every pitch forms a figure. By default the plate is driven by the full sound: every strong frequency, overtones included. Switch to *Your pitch* for repeatable figures: the fundamental is found by harmonic product spectrum and median-smoothed, and each new note gets fresh sand. That makes the same note give the same figure every time. 
- **Auto-gain** (on for mic and file) scales the drive so sand moves at any frequency, like turning up the amplifier. Between resonances the plate still has a real forced shape, a mix of its nearby modes, and that is what you see.
- **Audio file.** Play a song from your device. It never leaves your browser.
- **Square or round plate**, driven at the centre, off-centre or near the edge.
- **Resonance list and response curve.** Click a resonance to jump to it.
- **Vibration map** showing where the plate is still and where it moves, plus PNG snapshots.

## The physics

1. **Plate modes.** The square plate uses the classic Rayleigh/Chladni modes `cos(nπx)cos(mπy) ± cos(mπx)cos(nπy)`, with `f ∝ n² + m²`. The ± pairs are split slightly in frequency, as Poisson coupling does in real plates. The round plate uses the exact free-edge solution of Kirchhoff plate theory, `[J_n(kr) + C·I_n(kr)]·cos nθ`, with `k` and `C` solved numerically from the zero-moment and zero-shear edge conditions (Poisson ratio 0.3).
2. **Forced response.** Each mode answers the drive like a damped oscillator with quality factor Q. Its excitation is proportional to its amplitude at the drive point. A centre-driven plate therefore only shows centre-symmetric figures. Modes driven at one frequency add with phase, and different frequencies add in energy.
3. **Sand.** A grain only leaves the surface where the plate's peak acceleration exceeds gravity (Γ = a/g > 1). Each bounce lands it somewhere random nearby, with a hop that grows with Γ − 1. Grains therefore wander until they reach the still band around a nodal line, and stay there. Stronger driving narrows those bands into sharp lines.

Everything is computed in the browser with plain JavaScript and the Web Audio API. There is no build step and no dependencies.

## Run locally

```sh
git clone https://github.com/mrgehlot/cymatics.git
cd cymatics
python3 -m http.server 8000   # then open http://localhost:8000
```

The microphone needs a secure origin: `localhost` or HTTPS.

## Keys

`←` `→` semitone · `↑` `↓` 1 Hz (hold Shift for 10 Hz) · `R` fresh sand · `M` vibration map · `Space` pause

## License

MIT
