// Returns a greeting for the given name.
export function greet(name, greeting = "Hello", exclaim = true) {
  return `${greeting}, ${name}${exclaim === false ? "." : "!"}`;
}
