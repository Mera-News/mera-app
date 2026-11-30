import { Box } from '@/components/ui/box';
import { useColors } from '@/lib/theme/tokens';
import React from 'react';
import { StyleSheet } from 'react-native';

interface FlatCardSurfaceProps {
    /** Outer spacing (margins) for the host's list. */
    className?: string;
    children: React.ReactNode;
}

/**
 * The Feed's article row (ArticleCardBase's `flat` treatment), in ONE place.
 * A row, not a box (owner: the boards' row view): no fill, no border and no
 * glow around it, one hairline under it.
 */
const FlatCardSurface: React.FC<FlatCardSurfaceProps> = ({ className, children }) => {
    const { line } = useColors();
    return (
        <Box className={className}>
            <Box testID="card-surface" style={{ borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: line }}>
                {children}
            </Box>
        </Box>
    );
};

export default FlatCardSurface;
