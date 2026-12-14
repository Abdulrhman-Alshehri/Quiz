import { GlassButton } from '@/components/liquid-glass';

// Every button on the site, as Liquid Glass (GlassButton, "press"). The variants
// keep the meanings the deck-style buttons had:
//   primary  tinted glass in the surface's primary colour (brand blue, or white on blue pages)
//   danger   tinted red glass, for actions that change results
//   outline  clear glass, for secondary actions
//   quiet    clear glass, for the least important action in a row (cancel, back)
// Sizes follow the kit's row heights: xs and s are 32 and 40 px, the default 40 px,
// xl 48 px (the big buttons on phones). Text sizes are raised a little from the kit's,
// for Arabic. Without WebGL2 (or before the first frame) the kit shows its own plain
// CSS look, so there is no fallback here.
const SIZE = { xs: 'sm', s: 'md', md: 'md', xl: 'lg' };
const TEXT = { xs: 'text-[14px]', s: 'text-[15px]', md: 'text-[16px]', xl: 'text-[18px]' };
const LOOK = {
  primary: { material: 'tinted', className: 'bg-(--primary-bg) text-(--primary-fg)' },
  danger: { material: 'tinted', className: 'bg-[#dc2626] text-white' },
  outline: { material: 'clear', className: '' },
  quiet: { material: 'clear', className: '' },
};

export function Btn({ variant = 'outline', size = 'md', block = false, href, target, rel, className = '', children, ...rest }) {
  const look = LOOK[variant] || LOOK.outline;
  const classes = `btn-glass btn-glass--${variant} ${look.className} ${TEXT[size] || TEXT.md}${block ? ' w-full' : ''}${className ? ` ${className}` : ''}`;
  if (href) {
    return (
      <GlassButton asChild material={look.material} size={SIZE[size] || 'md'} className={classes} {...rest}>
        <a href={href} target={target} rel={rel}>
          {children}
        </a>
      </GlassButton>
    );
  }
  return (
    <GlassButton material={look.material} size={SIZE[size] || 'md'} className={classes} {...rest}>
      {children}
    </GlassButton>
  );
}
