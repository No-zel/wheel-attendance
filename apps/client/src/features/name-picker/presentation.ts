import type { NamePickerState, RaffleState } from '@wheel/shared';

// The shared presentation renders either wheel, while each keeps its own persisted picks.
export function pickerPresentation(state: NamePickerState): RaffleState {
  const picked = state.draw;
  return {
    serverTime: state.serverTime,
    draw: picked
      ? {
          id: picked.id,
          eventId: '',
          prizeId: '',
          prize: { name: 'Name Picker', description: '', category: 'A LITTLE CHRISTMAS LUCK' },
          status: picked.winner ? 'confirmed' : 'spinning',
          startsAt: picked.startsAt,
          revealAt: picked.revealAt,
          poolSize: picked.wheelNames.length,
          segments: picked.wheelNames.length,
          targetSegment: picked.targetSegment,
          wheelNames: picked.wheelNames,
          winner: picked.winner
            ? { ...picked.winner, department: null, status: 'confirmed', claimedAt: null }
            : null,
          imageUrl: null,
          previousDrawId: null,
          redrawReason: null,
          requireConfirmation: false,
        }
      : null,
    waiting: {
      eligibleCount: state.names.length,
      wheelNames: state.names,
      prize: { name: 'Name Picker', category: 'JUST FOR FUN', description: '', imageUrl: null },
    },
  };
}
