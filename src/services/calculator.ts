export function calculate(expression: string): number {
  if (expression.length > 160) throw new Error('Use an expression under 160 characters.');
  const normalized = expression.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
  const tokens = normalized.match(/(?:\d+(?:\.\d*)?|\.\d+)|[-+*/%^()]|\S/g) ?? [];
  let next = 0;
  if (!tokens.length || tokens.length > 100) throw new Error('Enter a shorter arithmetic expression.');

  function finite(value: number) {
    if (!Number.isFinite(value) || Math.abs(value) > 1e100) throw new Error('That result is outside the calculator range.');
    return value;
  }

  function signed(depth: number): number {
    if (depth > 24) throw new Error('This expression is nested too deeply.');
    const token = tokens[next++];
    if (token === '+' || token === '-') return (token === '-' ? -1 : 1) * signed(depth + 1);
    let value: number;
    if (token === '(') {
      value = sum(depth + 1);
      if (tokens[next++] !== ')') throw new Error('Close each opening parenthesis.');
    } else {
      if (!token || !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(token)) throw new Error('Enter a number or a parenthesized expression.');
      value = finite(Number(token));
    }
    if (tokens[next] === '^') {
      next += 1;
      const exponent = signed(depth + 1);
      if (Math.abs(exponent) > 1000) throw new Error('Use an exponent between −1000 and 1000.');
      value = finite(value ** exponent);
    }
    return value;
  }

  function product(depth: number) {
    let value = signed(depth);
    while (['*', '/', '%'].includes(tokens[next])) {
      const operator = tokens[next++];
      const operand = signed(depth);
      if (operator !== '*' && operand === 0) throw new Error('Division by zero is undefined.');
      value = finite(operator === '*' ? value * operand : operator === '/' ? value / operand : value % operand);
    }
    return value;
  }

  function sum(depth: number) {
    let value = product(depth);
    while (tokens[next] === '+' || tokens[next] === '-') {
      const operator = tokens[next++];
      const operand = product(depth);
      value = finite(operator === '+' ? value + operand : value - operand);
    }
    return value;
  }

  const result = sum(0);
  if (next !== tokens.length) throw new Error('Check the operators and parentheses.');
  return Number(result.toPrecision(14));
}

const units: Record<string, readonly [string, number]> = {
  mm: ['length', 0.001], cm: ['length', 0.01], m: ['length', 1], km: ['length', 1000],
  in: ['length', 0.0254], ft: ['length', 0.3048], yd: ['length', 0.9144], mi: ['length', 1609.344],
  mg: ['mass', 0.000001], g: ['mass', 0.001], kg: ['mass', 1],
  oz: ['mass', 0.028349523125], lb: ['mass', 0.45359237],
  ml: ['volume', 0.001], l: ['volume', 1],
};

export function convertUnit(value: number, from: string, to: string) {
  if (!Number.isFinite(value) || Math.abs(value) > 1e100) throw new Error('Enter a finite conversion value.');
  const source = from.toLowerCase().replace('°', '');
  const destination = to.toLowerCase().replace('°', '');
  if (['c', 'f', 'k'].includes(source) && ['c', 'f', 'k'].includes(destination)) {
    const celsius = source === 'f' ? (value - 32) * 5 / 9 : source === 'k' ? value - 273.15 : value;
    if (celsius < -273.150000000001) throw new Error('That temperature is below absolute zero.');
    const result = destination === 'f' ? celsius * 9 / 5 + 32 : destination === 'k' ? celsius + 273.15 : celsius;
    return Number(result.toPrecision(14));
  }
  const a = Object.prototype.hasOwnProperty.call(units, source) ? units[source] : null;
  const b = Object.prototype.hasOwnProperty.call(units, destination) ? units[destination] : null;
  if (!a || !b || a[0] !== b[0]) throw new Error('Choose supported units of the same kind.');
  return Number((value * a[1] / b[1]).toPrecision(14));
}
