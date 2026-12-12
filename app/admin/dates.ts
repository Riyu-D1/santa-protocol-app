const londonDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  day: "numeric",
  month: "short",
  year: "numeric"
});

export function formatLondonDate(date: Date): string {
  return londonDate.format(date);
}
