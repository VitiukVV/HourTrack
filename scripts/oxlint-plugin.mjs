/**
 * Project lint rules that oxlint has no built-in for.
 *
 * Spec 007: `void x.mutateAsync(...)` turns a failed write into an unhandled
 * rejection the user never hears about. Use `mutate` (errors reach the hook's
 * `onError`) or handle the rejection.
 */
const noVoidedMutateAsync = {
  create(context) {
    return {
      "UnaryExpression[operator='void'] > CallExpression[callee.property.name='mutateAsync']"(
        node,
      ) {
        context.report({
          node,
          message:
            'Do not void mutateAsync(): a failed write would go unnoticed. Use mutate() or handle the rejection.',
        });
      },
    };
  },
};

export default {
  meta: { name: 'hourtrack' },
  rules: { 'no-voided-mutate-async': noVoidedMutateAsync },
};
