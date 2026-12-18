import { all, create } from 'mathjs';

const MAX_EXPRESSION_LENGTH = 200;

const math = create(all);
const restrictedEvaluate = math.evaluate;

const DISABLED_FUNCTIONS = [
  'import',
  'createUnit',
  'reviver',
  'evaluate',
  'parse',
  'simplify',
  'derivative',
  'resolve',
];

math.import(
  Object.fromEntries(
    DISABLED_FUNCTIONS.map((name) => [
      name,
      () => {
        throw new Error(`Function "${name}" is disabled for security.`);
      },
    ])
  ),
  { override: true }
);

export const calculateToolDefinition = {
  type: 'function',
  function: {
    name: 'calculate',
    description:
      'Safely evaluate mathematical expressions, unit conversions (e.g. "5 km in miles"), percentages, and basic algebraic/trigonometric formulas.',
    parameters: {
      type: 'object',
      properties: {
        expression: {
          type: 'string',
          description:
            'The math expression or unit conversion to evaluate (maximum 200 characters), e.g. "(125 * 1.08) + 45" or "250 USD in EUR" or "72 degF to degC".',
        },
      },
      required: ['expression'],
    },
  },
};

function formatMathResult(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string') {
    return String(value);
  }
  if (typeof value === 'object' && typeof value.toString === 'function') {
    return value.toString();
  }
  return JSON.stringify(value);
}

export async function executeCalculate(args = {}) {
  const raw = typeof args.expression === 'string' ? args.expression.trim() : '';
  if (!raw) {
    return JSON.stringify({ error: 'Missing required "expression" argument.' });
  }
  if (raw.length > MAX_EXPRESSION_LENGTH) {
    return JSON.stringify({
      error: `Expression exceeds maximum allowed length of ${MAX_EXPRESSION_LENGTH} characters.`,
    });
  }

  try {
    const result = restrictedEvaluate(raw);
    const formatted = formatMathResult(result);
    return JSON.stringify({
      expression: raw,
      result: formatted,
    });
  } catch (err) {
    return JSON.stringify({
      expression: raw,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
