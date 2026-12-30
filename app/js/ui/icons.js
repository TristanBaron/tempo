const PATHS = {
  home: "M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z", week: "M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM4 10.5h16M8 3.5V7M16 3.5V7",
  meals: "M7 4v16M4.5 4v4.5a2.5 2.5 0 0 0 5 0V4M17 20v-7M17 13c-2 0-3-2-3-4.500S15.500 4 17 4z", sport: "M8 12h8M6 7.500v9M18 7.500v9M3.500 9.500v5M20.500 9.500v5", tasks: "M4 12.500 9 17.500 20 6.500",
  gear: "M4 7h9M17 7h3M4 17h3M11 17h9M15 4.800v4.400M9 14.800v4.400", left: "M14.500 5.500 8 12l6.500 6.500", right: "M9.500 5.500 16 12l-6.500 6.500", close: "M6 6l12 12M18 6 6 18", play: "M8 5.500v13l11-6.500z", add: "M12 5v14M5 12h14", heart: "M12 20S4 15 4 9.300A4.300 4.300 0 0 1 12 7a4.300 4.300 0 0 1 8 2.300C20 15 12 20 12 20z", swap: "M4 8h14l-3.500-3.500M20 16H6l3.500 3.500",
};
export function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), path = document.createElementNS(svg.namespaceURI, "path");
  svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("class", "icon"); svg.setAttribute("aria-hidden", "true");
  path.setAttribute("d", PATHS[name]); svg.append(path);
  return svg;
}
