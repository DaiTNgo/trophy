import { useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { matchesSearch } from "@/lib/search-text";
import { cn } from "@/lib/utils";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export type ComboboxOption = { value: string; label: string };

// cmdk's default filter is not accent-insensitive; match Vietnamese text without diacritics.
const accentInsensitiveFilter = (_value: string, search: string, keywords?: string[]) =>
  matchesSearch(keywords?.[0] ?? "", search) ? 1 : 0;

/** shadcn Combobox (Popover + Command) with Vietnamese accent-insensitive search. */
export function Combobox({
  id,
  value,
  options,
  onChange,
  placeholder,
  searchPlaceholder,
  emptyText,
  disabled,
}: {
  id?: string;
  value: string;
  options: ComboboxOption[];
  onChange: (value: string) => void;
  placeholder: string;
  searchPlaceholder: string;
  emptyText: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.value === value) ?? null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className="flex h-12 w-full items-center justify-between gap-2 rounded-md border border-text-base disabled:border-border-subtle bg-white px-3 py-2 text-left text-body-md text-on-surface shadow-sm focus-visible:border-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary disabled:cursor-not-allowed disabled:bg-surface-variant/30 disabled:opacity-60"
        >
          <span className={cn("truncate", !selected && "text-on-surface-variant")}>
            {selected?.label ?? placeholder}
          </span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-(--radix-popover-trigger-width) min-w-72 border-outline-variant p-0"
      >
        <Command filter={accentInsensitiveFilter}>
          <CommandInput placeholder={searchPlaceholder} className="text-body-md" />
          <CommandList>
            <CommandEmpty>{emptyText}</CommandEmpty>
            <CommandGroup>
              {options.map((option) => (
                <CommandItem
                  key={option.value}
                  value={option.value}
                  keywords={[option.label]}
                  onSelect={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                  className="cursor-pointer"
                >
                  <Check
                    className={cn(option.value === value ? "opacity-100" : "opacity-0")}
                    aria-hidden="true"
                  />
                  {option.label}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
