import Image from "next/image";

/**
 * The EcoCharge wordmark (brief 16 §3.1): one clean vector, in two files
 * because the leaf's bolt is a cut-out on the light one and would read as a
 * black gap on a dark ground. Mantine's `mantine-light-hidden` /
 * `mantine-dark-hidden` classes show exactly one of them for the active scheme,
 * so there is no flash and no client-side branch.
 */
export function Logo({ height = 40 }: { height?: number }) {
  const width = Math.round((height * 607) / 178);

  return (
    <>
      <Image
        priority
        unoptimized
        alt="EcoCharge"
        className="mantine-dark-hidden"
        height={height}
        src="/brand/ecocharge-logo.svg"
        style={{ height, width: "auto" }}
        width={width}
      />
      <Image
        priority
        unoptimized
        alt="EcoCharge"
        className="mantine-light-hidden"
        height={height}
        src="/brand/ecocharge-logo-on-dark.svg"
        style={{ height, width: "auto" }}
        width={width}
      />
    </>
  );
}
