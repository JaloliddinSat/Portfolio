// Where a piece on the Missing list is sold.

const LONGEST = 2000;

/** The web address in what was pasted or typed, or null if there is none. Shops' share buttons put words around it. */
export const shopLink = (text) => {
  const typed = text.trim();
  const address = typed.match(/https?:\/\/\S+/i)?.[0] || (/^[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}(?:[/?#]\S*)?$/i.test(typed) ? `https://${typed}` : "");
  try {
    const { href, hostname } = new URL(address);
    return hostname.includes(".") && href.length <= LONGEST ? href : null;
  } catch {
    return null;
  }
};

/** The shop, as people say it: uniqlo.com. */
export const shopOf = (link) => new URL(link).hostname.replace(/^www\d?\./, "");

/** Whether an address is that of a picture, which is what "Copy image address" gives. */
export const isPictureLink = (link) => /\.(?:avif|gif|jpe?g|png|webp)$/i.test(new URL(link).pathname);

/** What tells two pages of the same shop apart: the end of the address. */
export const pageOf = (link) => {
  const { pathname, search } = new URL(link);
  const page = pathname + search;
  return page.length > 44 ? `…${page.slice(-43)}` : page;
};
