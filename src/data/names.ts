// Placeholder unit names (docs/04-progression.md "Names and identity"). A recruit gets a name
// from this list, picked with the seeded PRNG; names repeat only once a player has used them all.
export const UNIT_NAMES: readonly string[] = [
  'Biscuit', 'Bolt', 'Bonk', 'Buttons', 'Chip', 'Clank', 'Cogsworth', 'Crumpet', 'Dash', 'Dinky',
  'Doodle', 'Fizz', 'Gizmo', 'Gumdrop', 'Hopper', 'Jelly', 'Jinx', 'Kettle', 'Kipper', 'Loopy',
  'Marbles', 'Muffin', 'Nibbles', 'Noodle', 'Nugget', 'Pebble', 'Pickle', 'Pogo', 'Pudding', 'Rivet',
  'Rumble', 'Rusty', 'Scamp', 'Socks', 'Sprocket', 'Squeak', 'Sunny', 'Taffy', 'Tinker', 'Toffee',
  'Turnip', 'Waffles', 'Widget', 'Wobble', 'Ziggy',
];

/**
 * Titles earned by career kills (docs/04-progression.md "Names and identity"), lowest first. A unit
 * shows the highest title its kills reach, after its name: "Pip the Brave". Placeholders.
 */
export const UNIT_TITLES: readonly { readonly kills: number; readonly title: string }[] = [
  { kills: 3, title: 'the Brave' },
  { kills: 5, title: 'the Slayer' },
  { kills: 10, title: 'the Legend' },
];
