export function formatFarmerName(value: string) {
  return value
    .toLowerCase()
    .replace(
      /(^|[\s'-])(\p{L})/gu,
      (_, separator: string, letter: string) =>
        separator + letter.toUpperCase(),
    );
}
