/** A bonus or modifier with its sign: "+3", "+0", "-1". */
export const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
