import { CARD_IMAGES, CARD_NAMES } from '../../../shared/cardCatalog.js';
import { isCardArtworkReady } from './cardArtwork.js';

/** A failed download must not hide the identity of an already revealed card.
 * @param {{ cardId: number, slot?: number }} props */
export function FinalCard({ cardId, slot }) {
  const name = CARD_NAMES[cardId];
  const src = CARD_IMAGES[cardId];
  const alt = slot ? `Slot ${slot}, face up` : name;
  if (!isCardArtworkReady(src)) {
    return <span className="setup-card card-fallback" role="img" aria-label={slot ? `${alt}, ${name}` : name}>{name}</span>;
  }
  return <img className="setup-card" src={src} alt={alt} aria-description={slot ? name : undefined} draggable={false} />;
}
