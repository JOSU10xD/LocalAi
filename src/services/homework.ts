import { calculate } from './calculator';

export interface StudySolution {
  subject: 'Mathematics' | 'Statistics' | 'Physics' | 'Chemistry' | 'Geometry';
  title: string;
  verifiedAnswer: string;
  steps: string[];
  hint: string;
  practicePrompt: string;
  table?: { headers: string[]; rows: string[][] };
}

function round(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Number(n.toPrecision(6)));
}

function parseLinearSide(side: string): { coeff: number; constant: number } | undefined {
  const clean = side.replace(/\s+/g, '').replace(/−/g, '-');
  if (!clean || !/^[+-]?[0-9.xX]+(?:[+-][0-9.xX]+)*$/.test(clean)) return;
  const terms = clean.match(/[+-]?[^+-]+/g) ?? [];
  let coeff = 0;
  let constant = 0;
  for (const term of terms) {
    if (/x/i.test(term)) {
      const numStr = term.replace(/x/i, '');
      const val = numStr === '' || numStr === '+' ? 1 : numStr === '-' ? -1 : Number(numStr);
      if (!Number.isFinite(val)) return;
      coeff += val;
    } else {
      const val = Number(term);
      if (!Number.isFinite(val)) return;
      constant += val;
    }
  }
  return { coeff, constant };
}

export function solveLinearEquation(equation: string): StudySolution | undefined {
  const parts = equation.replace(/^(?:solve\s+)/i, '').split('=');
  if (parts.length !== 2) return;
  const left = parseLinearSide(parts[0]);
  const right = parseLinearSide(parts[1]);
  if (!left || !right) return;
  const a = left.coeff - right.coeff;
  const b = right.constant - left.constant;
  if (a === 0) return;
  const x = b / a;
  // Numerical verification
  const lhs = left.coeff * x + left.constant;
  const rhs = right.coeff * x + right.constant;
  if (Math.abs(lhs - rhs) > 1e-6) return;
  return {
    subject: 'Mathematics',
    title: `Solve ${equation.replace(/^(?:solve\s+)/i, '').trim()}`,
    verifiedAnswer: `x = ${round(x)}`,
    steps: [
      `Combine x-terms on the left: (${round(left.coeff)} - ${round(right.coeff)})x = ${round(a)}x`,
      `Combine constants on the right: ${round(right.constant)} - (${round(left.constant)}) = ${round(b)}`,
      `Divide both sides by ${round(a)}: x = ${round(b)} / ${round(a)} = ${round(x)}`,
      `Verified: LHS (${round(lhs)}) = RHS (${round(rhs)})`,
    ],
    hint: 'Group all variable terms on one side and constant numbers on the other before dividing.',
    practicePrompt: `Try solving ${round(a)}x + ${round(a * 2)} = ${round(b + a * 2)}.`,
  };
}

export function solveQuadraticEquation(equation: string): StudySolution | undefined {
  const clean = equation.replace(/^(?:solve\s+)/i, '').replace(/\s+/g, '').replace(/−/g, '-');
  const m = /^([+-]?\d*(?:\.\d+)?)x\^2([+-]\d*(?:\.\d+)?x)?([+-]\d+(?:\.\d+)?)?=0$/i.exec(clean);
  if (!m) return;
  const a = m[1] === '' || m[1] === '+' ? 1 : m[1] === '-' ? -1 : Number(m[1]);
  const bStr = (m[2] ?? '').replace(/x/i, '');
  const b = !m[2] ? 0 : bStr === '+' || bStr === '' ? 1 : bStr === '-' ? -1 : Number(bStr);
  const c = m[3] ? Number(m[3]) : 0;
  if (!Number.isFinite(a) || a === 0 || !Number.isFinite(b) || !Number.isFinite(c)) return;
  const disc = b * b - 4 * a * c;
  if (disc < 0) {
    return {
      subject: 'Mathematics',
      title: `Solve ${clean}`,
      verifiedAnswer: 'No real roots (discriminant < 0)',
      steps: [
        `Identify coefficients: a = ${round(a)}, b = ${round(b)}, c = ${round(c)}`,
        `Compute discriminant Δ = b² - 4ac = ${round(b)}² - 4(${round(a)})(${round(c)}) = ${round(disc)}`,
        'Since Δ < 0, the roots are complex rather than real.',
      ],
      hint: 'Check the sign of b² - 4ac first to know how many real solutions exist.',
      practicePrompt: 'What happens if you decrease c so that b² - 4ac ≥ 0?',
    };
  }
  const sqrtD = Math.sqrt(disc);
  const x1 = (-b + sqrtD) / (2 * a);
  const x2 = (-b - sqrtD) / (2 * a);
  return {
    subject: 'Mathematics',
    title: `Solve ${clean}`,
    verifiedAnswer: Math.abs(x1 - x2) < 1e-9 ? `x = ${round(x1)}` : `x = ${round(x1)} or x = ${round(x2)}`,
    steps: [
      `Coefficients: a = ${round(a)}, b = ${round(b)}, c = ${round(c)}`,
      `Discriminant Δ = b² - 4ac = ${round(disc)}, √Δ = ${round(sqrtD)}`,
      `Apply quadratic formula x = (-b ± √Δ) / (2a)`,
      `Verified: f(${round(x1)}) = ${round(a * x1 * x1 + b * x1 + c)}, f(${round(x2)}) = ${round(a * x2 * x2 + b * x2 + c)}`,
    ],
    hint: 'Always check whether factoring works first, or use x = (-b ± √(b² - 4ac)) / 2a.',
    practicePrompt: 'Verify your roots by substituting both values back into the original equation.',
  };
}

export function solveHomework(raw: string): StudySolution | undefined {
  const text = raw.trim();
  const quad = solveQuadraticEquation(text);
  if (quad) return quad;
  const linear = solveLinearEquation(text);
  if (linear) return linear;

  // Descriptive statistics: "stats: 2, 4, 6, 8" or "mean of 10, 20, 30"
  const statsMatch = /^(?:stats?|mean|average|median|std(?:dev)?)\s*(?:of|:)?\s*([-+0-9.,\s]+)$/i.exec(text);
  if (statsMatch) {
    const nums = statsMatch[1].split(/[,\s]+/).map(Number).filter(n => Number.isFinite(n));
    if (nums.length >= 2 && nums.length <= 50) {
      const sorted = [...nums].sort((a, b) => a - b);
      const mean = nums.reduce((s, n) => s + n, 0) / nums.length;
      const mid = Math.floor(sorted.length / 2);
      const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
      const variance = nums.reduce((s, n) => s + (n - mean) ** 2, 0) / nums.length;
      const stdDev = Math.sqrt(variance);
      return {
        subject: 'Statistics',
        title: `Statistics for ${nums.length} values`,
        verifiedAnswer: `Mean = ${round(mean)}, Median = ${round(median)}, σ = ${round(stdDev)}`,
        steps: [
          `Sorted values: ${sorted.map(round).join(', ')}`,
          `Mean = (${nums.map(round).join(' + ')}) / ${nums.length} = ${round(mean)}`,
          `Median = ${round(median)}`,
          `Population std dev σ = √(${round(variance)}) = ${round(stdDev)}`,
        ],
        hint: 'Sort the data first to find the median, and square deviations from the mean for standard deviation.',
        practicePrompt: 'How does adding an outlier change the mean versus the median?',
        table: {
          headers: ['Metric', 'Value'],
          rows: [
            ['Count', String(nums.length)],
            ['Mean', round(mean)],
            ['Median', round(median)],
            ['Min / Max', `${round(sorted[0])} / ${round(sorted[sorted.length - 1])}`],
            ['Std Dev (σ)', round(stdDev)],
          ],
        },
      };
    }
  }

  // Trigonometry: sin/cos/tan(30 deg)
  const trig = /^(sin|cos|tan)\s*\(?\s*([+-]?\d+(?:\.\d+)?)\s*(deg|rad|°)?\s*\)?$/i.exec(text);
  if (trig) {
    const fn = trig[1].toLowerCase() as 'sin' | 'cos' | 'tan';
    const val = Number(trig[2]);
    const isDeg = !trig[3] || trig[3].toLowerCase() !== 'rad';
    const rad = isDeg ? (val * Math.PI) / 180 : val;
    const out = fn === 'sin' ? Math.sin(rad) : fn === 'cos' ? Math.cos(rad) : Math.tan(rad);
    return {
      subject: 'Geometry',
      title: `${fn}(${val}${isDeg ? '°' : ' rad'})`,
      verifiedAnswer: round(out),
      steps: [
        isDeg ? `Convert ${val}° to radians: ${val} × π / 180 = ${round(rad)} rad` : `Angle is ${val} rad`,
        `Evaluate ${fn}(${round(rad)}) = ${round(out)}`,
      ],
      hint: 'Check whether your angle is in degrees or radians before evaluating.',
      practicePrompt: `What is ${fn === 'sin' ? 'cos' : 'sin'}(${val}${isDeg ? '°' : ' rad'})?`,
    };
  }

  // Chemistry pH: "pH of 0.001 M"
  const ph = /^pH\s+(?:of\s+)?([0-9.eE+-]+)\s*M?$/i.exec(text);
  if (ph) {
    const conc = Number(ph[1]);
    if (Number.isFinite(conc) && conc > 0) {
      const value = -Math.log10(conc);
      return {
        subject: 'Chemistry',
        title: `pH for [H⁺] = ${conc} M`,
        verifiedAnswer: `pH = ${round(value)}`,
        steps: [
          `Use pH = -log₁₀([H⁺])`,
          `pH = -log₁₀(${conc}) = ${round(value)}`,
        ],
        hint: 'Each 10× decrease in [H⁺] increases pH by 1 unit.',
        practicePrompt: 'Is this solution acidic, neutral, or basic at 25°C?',
      };
    }
  }

  // Physics kinetic energy: "kinetic energy m=2 v=5"
  const ke = /^kinetic\s+energy\s+m\s*=\s*([0-9.]+)\s+v\s*=\s*([0-9.]+)$/i.exec(text);
  if (ke) {
    const m = Number(ke[1]);
    const v = Number(ke[2]);
    const energy = calculate(`0.5 * ${m} * ${v}^2`);
    return {
      subject: 'Physics',
      title: `Kinetic Energy (m=${m} kg, v=${v} m/s)`,
      verifiedAnswer: `KE = ${round(energy)} J`,
      steps: [
        `Formula: KE = ½ m v²`,
        `Substitute m = ${m} kg and v = ${v} m/s: KE = 0.5 × ${m} × ${v}² = ${round(energy)} J`,
      ],
      hint: 'Because velocity is squared, doubling speed quadruples kinetic energy.',
      practicePrompt: `What would KE be if velocity doubled to ${v * 2} m/s?`,
    };
  }

  return undefined;
}
