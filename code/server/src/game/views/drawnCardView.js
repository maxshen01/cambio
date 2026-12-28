// Builds the pending drawn-card view authorized for one recipient.
/** Project the authoritative source and only the face authorized for this recipient.
 * @param {import('../types.js').Player} player @param {string} recipientId
 * @returns {import('../../../../shared/protocol.js').CardDrawnNotice}
 */
export function toDrawnCardView(player, recipientId) {
  if (!player.drawnCard) throw new Error('No pending drawn card to project');
  const source = player.drawnFrom;
  if (!source) throw new Error('No pending draw source to project');
  const owner = player.id === recipientId;
  const availablePower = owner && source === 'deck' && !player.drawnCardRevealed ? player.drawnCard.power : null;
  return source === 'discard' || player.drawnCardRevealed || owner
    ? { playerId: player.id, source, faceUp: true, cardId: player.drawnCard.cardId, availablePower }
    : { playerId: player.id, source, faceUp: false, availablePower: null };
}
