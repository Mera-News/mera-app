import { Box } from '@/components/ui/box';
import { useColors } from '@/lib/theme/tokens';
import React from 'react';

interface FlatCardSurfaceProps {
    /** Outer spacing (margins) for the host's list. */
    className?: string;
    children: React.ReactNode;
}

/** Rounded-2xl at this app's 14pt rem. */
export const CARD_RADIUS = 14;

/**
 * The article card's surface, in ONE place (the Feed's full cards and both compact cards draw it):
 * a rounded box on the surface colour with a 1pt line edge (owner: main's card structure, in the
 * flat look: no glass, no shadow, no glow).
 */
const FlatCardSurface: React.FC<FlatCardSurfaceProps> = ({ className, children }) => {
    const { surface, line } = useColors();
    return (
        <Box
            className={className}
            testID="card-surface"
            style={{ borderRadius: CARD_RADIUS, overflow: 'hidden', backgroundColor: surface, borderWidth: 1, borderColor: line }}
        >
            {children}
        </Box>
    );
};

export default FlatCardSurface;
