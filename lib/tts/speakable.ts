// Make written text SPEAKABLE: a neural voice reads "27.3 mA" as letters and "V = IR" as noise, so units,
// symbols and operators are spelled out the way a teacher would say them. Pure.

const UNITS: [RegExp, string][] = [
  [/(\d)\s?kΩ/g, '$1 kilo-ohms'], [/(\d)\s?MΩ/g, '$1 mega-ohms'], [/(\d)\s?Ω/g, '$1 ohms'],
  [/(\d)\s?mA\b/g, '$1 milliamps'], [/(\d)\s?µA\b/g, '$1 microamps'], [/(\d)\s?A\b/g, '$1 amps'],
  [/(\d)\s?mV\b/g, '$1 millivolts'], [/(\d)\s?kV\b/g, '$1 kilovolts'], [/(\d)\s?V\b/g, '$1 volts'],
  [/(\d)\s?mW\b/g, '$1 milliwatts'], [/(\d)\s?kW\b/g, '$1 kilowatts'], [/(\d)\s?W\b/g, '$1 watts'],
  [/(\d)\s?kHz\b/g, '$1 kilohertz'], [/(\d)\s?MHz\b/g, '$1 megahertz'], [/(\d)\s?Hz\b/g, '$1 hertz'],
  [/(\d)\s?µF\b/g, '$1 microfarads'], [/(\d)\s?nF\b/g, '$1 nanofarads'], [/(\d)\s?pF\b/g, '$1 picofarads'],
  [/(\d)\s?mH\b/g, '$1 millihenries'],
  [/(\d)\s?cm\/s\b/g, '$1 centimetres per second'], [/(\d)\s?m\/s²/g, '$1 metres per second squared'], [/(\d)\s?m\/s\b/g, '$1 metres per second'],
  [/(\d)\s?kg\b/g, '$1 kilograms'], [/(\d)\s?cm\b/g, '$1 centimetres'], [/(\d)\s?mm\b/g, '$1 millimetres'], [/(\d)\s?ms\b/g, '$1 milliseconds'], [/(\d)\s?µs\b/g, '$1 microseconds'],
  [/(\d)\s?°C\b/g, '$1 degrees Celsius'], [/(\d)\s?°/g, '$1 degrees'], [/(\d)\s?%/g, '$1 percent'],
]
const SYMBOLS: [RegExp, string][] = [
  [/≈/g, ' is approximately '], [/≠/g, ' is not equal to '], [/≤/g, ' is at most '], [/≥/g, ' is at least '],
  [/×/g, ' times '], [/·/g, ' times '], [/÷/g, ' divided by '], [/→/g, ' gives '], [/−/g, ' minus '],
  [/²/g, ' squared'], [/³/g, ' cubed'], [/√/g, 'square root of '], [/π/g, 'pi'], [/Δ/g, 'change in '], [/Ω/g, ' ohms'], [/µ/g, 'micro'],
  [/\s=\s/g, ' equals '], [/\s\/\s/g, ' over '], [/\s\+\s/g, ' plus '], [/\s-\s/g, ' minus '], [/\s\*\s/g, ' times '],
  [/\bV\s*=\s*IR\b/g, 'V equals I times R'], [/\bI\s*=\s*V\s*over\s*R\b/g, 'I equals V over R'],
]

const LATEX: Record<string, string> = { pi: 'pi', cdot: ' times ', times: ' times ', div: ' divided by ', Delta: 'change in ', delta: 'delta', theta: 'theta', omega: 'omega', Omega: 'ohms', mu: 'mu', lambda: 'lambda', sqrt: 'square root of ', frac: ' ', left: '', right: '', approx: ' is approximately ', leq: ' is at most ', geq: ' is at least ', infty: 'infinity' }

export function speakable(text: string): string {
  let t = text.replace(/\$\$?([^$]+)\$\$?/g, '$1').replace(/\\(?:text|mathrm|mathbf|vec|hat)\{([^{}]*)\}/g, '$1').replace(/\\[,;:! ]/g, ' ')
  t = t.replace(/\^\s*\{?2\}?(?!\d)/g, ' squared').replace(/\^\s*\{?3\}?(?!\d)/g, ' cubed').replace(/\^\s*\{([^{}]*)\}|\^\s*(-?\w+)/g, (_, a, b) => ` to the power ${a ?? b}`)
  // Inside out, so a fraction within a root, or within another fraction, is read as one.
  for (let n = 0; n < 4 && /\\frac/.test(t); n++) t = t.replace(/\\d?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, ' $1 over $2 ').replace(/\\sqrt\s*\{([^{}\\]*)\}/g, ' square root of $1 ')
  t = t.replace(/\\([a-zA-Z]+)/g, (_, c: string) => ` ${LATEX[c] ?? c} `).replace(/[{}^_]/g, ' ')
  for (const [re, to] of UNITS) t = t.replace(re, to)
  for (const [re, to] of SYMBOLS) t = t.replace(re, to)
  return t.replace(/\s+/g, ' ').replace(/\s([,.;:!?])/g, '$1').trim()
}

/** Split streamed text into finished sentences + the unfinished rest. Pure, exported for the test. */
export function takeSentences(text: string): { done: string[]; rest: string } {
  const out: string[] = []
  // A sentence ends at . ! ? FOLLOWED BY whitespace (so 3.62 and m/s².x stay whole), or at a line break.
  const end = /[.!?]+(?=\s)|\n+/g
  let last = 0
  for (let m = end.exec(text); m; m = end.exec(text)) {
    const s = text.slice(last, end.lastIndex).trim()
    if (s) out.push(s)
    last = end.lastIndex
  }
  return { done: out, rest: text.slice(last) } // exact slice: the caller counts spoken characters from its length
}

/** Markdown/LaTeX that reads badly aloud: headings, bullets, emphasis, display maths and code. Pure. */
export function forSpeech(line: string): string {
  return line
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/^\s*(#{1,6}|[-*+]|\d+\.)\s+/gm, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** A model's answer as it is said in a call, sentence by sentence as it is written: formulas in words, no markup. `add` takes the
 *  next piece and returns what is ready to be shown and spoken; `end` returns the rest. Pure. */
export function spokenStream(fix: (sentence: string) => string = (s) => s) {
  let waiting = ''
  const say = (s: string) => speakable(forSpeech(fix(s).replace(/\$\$/g, '$').replace(/\\\(|\\\)|\\\[|\\\]/g, ' ')))
  const join = (xs: string[]) => xs.map(say).filter(Boolean).map((s) => s + ' ').join('')
  return {
    add(piece: string) {
      waiting += piece
      const { done, rest } = takeSentences(waiting)
      waiting = rest
      return join(done)
    },
    end() {
      const last = join([waiting])
      waiting = ''
      return last
    },
  }
}

const UNITS_UP: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 }
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }
/** "a two hundred and twenty volt supply" → "a 220 volt supply": numbers as heard, written so that they can be reckoned with.
 *  A lone "one" is left alone ("which one"), and so are ordinals ("the second law"). Pure. */
export function numbersFromSpeech(text: string): string {
  const small = [...Object.keys(UNITS_UP), ...Object.keys(TENS)].join('|')
  const run = new RegExp(`\\b(?:${small})(?:[\\s-]+(?:(?:and\\s+)?(?:${small})|hundred|thousand|million|point))*\\b`, 'gi')
  return text.replace(run, (said) => {
    if (/^one$/i.test(said)) return said
    const [whole, ...after] = said.toLowerCase().split(/\s+point\s+/)
    let total = 0, part = 0
    for (const w of whole.split(/[\s-]+/)) {
      if (w in UNITS_UP) part += UNITS_UP[w]
      else if (w in TENS) part += TENS[w]
      else if (w === 'hundred') part = (part || 1) * 100
      else if (w === 'thousand' || w === 'million') { total += (part || 1) * (w === 'thousand' ? 1000 : 1e6); part = 0 }
    }
    const digits = after.join(' ').split(/[\s-]+/).filter((w) => w in UNITS_UP).map((w) => UNITS_UP[w]).join('')
    return `${total + part}${digits ? `.${digits}` : ''}`
  })
}
