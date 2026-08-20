export function newestStatusWins(current, incoming) {
  if (!current || !current.statusTs) return incoming;
  const currentTs = new Date(current.statusTs).getTime();
  const incomingTs = new Date(incoming.statusTs).getTime();
  return incomingTs >= currentTs ? incoming : current;
}
