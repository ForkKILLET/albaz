import path from "node:path";
const getDistDir = () => {
  return path.resolve(import.meta.dirname, "..", "dist");
};
export {
  getDistDir
};
//# sourceMappingURL=index.js.map
