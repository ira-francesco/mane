// The files of the brand, straight from `brand/`: there is one copy of each.
import favicon from "../../../../brand/favicon.svg";
import logoDark from "../../../../brand/logo-dark.svg";
import logo from "../../../../brand/logo.svg";

export const BRAND = {
  /** Symbol and name, on a light and on a dark ground. */
  logo,
  logoDark,
  /** The simplified symbol, for 24 px or less, on a ground of its own. */
  smallMark: favicon,
};

/** Written here because the address of the file is only known to the code. */
export function setFavicon(): void {
  const link = document.createElement("link");
  link.rel = "icon";
  link.type = "image/svg+xml";
  link.href = favicon;
  document.head.append(link);
}
