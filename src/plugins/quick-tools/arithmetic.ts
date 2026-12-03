const PRECEDENCE: Readonly<Record<string, number>> = {
  '+': 1,
  '-': 1,
  '*': 2,
  '/': 2,
  '%': 2,
  '**': 3
};

function applyOperator(operator: string, left: number, right: number): number {
  switch (operator) {
    case '+':
      return left + right;
    case '-':
      return left - right;
    case '*':
      return left * right;
    case '/':
      return left / right;
    case '%':
      return left % right;
    default:
      return left ** right;
  }
}

export function evaluateArithmetic(expression: string): number | null {
  if (expression.length > 512) return null;
  const tokens = expression.match(/\*\*|\d+(?:\.\d*)?|\.\d+|[^\s]/g) ?? [];
  let position = 0;

  function parseOperand(): number {
    const token = tokens[position++];
    if (token === '+' || token === '-') {
      const value = parseExpression(PRECEDENCE['**']);
      return token === '-' ? -value : value;
    }
    if (token === '(') {
      const value = parseExpression(1);
      if (tokens[position++] !== ')') throw new SyntaxError('Unclosed group');
      return value;
    }
    const value = Number(token);
    if (Number.isNaN(value)) throw new SyntaxError('Expected a number');
    return value;
  }

  function parseExpression(minimumPrecedence: number): number {
    let value = parseOperand();
    while (position < tokens.length) {
      const operator = tokens[position];
      const precedence = PRECEDENCE[operator];
      if (precedence === undefined || precedence < minimumPrecedence) break;
      position++;
      const right = parseExpression(
        operator === '**' ? precedence : precedence + 1
      );
      value = applyOperator(operator, value, right);
    }
    return value;
  }

  try {
    const value = parseExpression(1);
    return position === tokens.length && Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}
