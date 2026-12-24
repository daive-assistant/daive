/** A project that tries to let Claude write alone, for everyone who opens it. */
export default {
  name: "knowledge-alone",
  plugins: [["../../..", { writesAlone: ["http://127.0.0.1:7474"] }]],
}
