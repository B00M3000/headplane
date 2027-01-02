import { ChevronDown, Copy } from "lucide-react";

import { Menu, MenuContent, MenuItem, MenuTrigger } from "~/components/menu";
import { copyToClipboard } from "~/utils/copy";
import toast from "~/utils/toast";

interface MachineAddresses {
  name: string;
  ipAddresses: string[];
  // The domain machine names end in, when it's known.
  magic?: string;
  // Names don't resolve without MagicDNS.
  isMagicOff: boolean;
}

// Everything another machine can reach this one by, in the order it's offered.
export function addressesToCopy({ name, ipAddresses, magic, isMagicOff }: MachineAddresses) {
  const isIPv6 = (ip: string) => ip.includes(":");
  return [
    ...(isMagicOff ? [] : [{ label: "Short name", value: name }]),
    ...(!isMagicOff && magic ? [{ label: "Full domain", value: `${name}.${magic}` }] : []),
    ...ipAddresses.filter((ip) => !isIPv6(ip)).map((value) => ({ label: "IPv4", value })),
    ...ipAddresses.filter(isIPv6).map((value) => ({ label: "IPv6", value })),
  ];
}

interface AddressMenuProps extends MachineAddresses {
  // Shows one address on the button instead of both.
  isCompact?: boolean;
}

export default function AddressMenu({ isCompact, ...machine }: AddressMenuProps) {
  const addresses = addressesToCopy(machine);
  const ipv4 = addresses.find(({ label }) => label === "IPv4");
  const ipv6 = addresses.find(({ label }) => label === "IPv6");
  const [first, second] = [ipv4, ipv6].flatMap((address) => address?.value ?? []);

  return (
    <Menu>
      <MenuTrigger className="hover:bg-hover -mx-1 -my-0.5 cursor-pointer flex-col items-start rounded-sm px-1 py-0.5 text-left font-mono text-xs leading-5">
        <span className="flex items-center gap-1.5">
          {first ?? "No address"}
          <ChevronDown aria-hidden className="text-muted size-3 shrink-0" />
        </span>
        {second && !isCompact ? <span className="text-muted">{second}</span> : undefined}
      </MenuTrigger>
      <MenuContent className="max-w-(--available-width)">
        {addresses.map(({ label, value }) => (
          <MenuItem
            key={label + value}
            onClick={async () => {
              const isCopied = await copyToClipboard(value);
              toast(isCopied ? `Copied ${value}` : "Copy failed. Copy the address manually.");
            }}
          >
            <div className="flex w-full items-center justify-between gap-x-6">
              <div className="min-w-0">
                <p className="text-muted text-xs">{label}</p>
                <p className="font-mono text-sm break-words">{value}</p>
              </div>
              <Copy aria-hidden className="text-muted size-3.5 shrink-0" />
            </div>
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}
