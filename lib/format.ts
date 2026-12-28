export const money = (amount: number): string =>
  "$" + amount.toLocaleString("en-US");
