import type { FocusReturnOffer } from '@moko/agent-contract/focus'
import { Button } from '@moko/ui/components/button'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from '@moko/ui/components/item'
import { SectionHeader } from '@moko/ui/components/section-header'

function returnRequest(tag: string): string {
  return `I'd like to return to ${tag}. Can you give me a fresh problem on it?`
}

function ReturnOffers({
  offers,
  onReturn,
  disabled,
}: {
  offers: readonly FocusReturnOffer[] | undefined
  onReturn?: (tag: string) => void
  disabled?: boolean
}) {
  if (offers === undefined || offers.length === 0 || onReturn === undefined) {
    return
  }
  return (
    <section aria-label="Return offers" className="flex flex-col gap-3">
      <SectionHeader as="p" title="Come back to" />
      <ul className="flex flex-col gap-2">
        {offers.map((offer) => (
          <li key={offer.tag}>
            <Item variant="outline">
              <ItemContent>
                <ItemTitle className="text-ui">{offer.tag}</ItemTitle>
                <ItemDescription className="text-meta">
                  This was a sticking point in your recent attempts. A fresh problem is here if you
                  want one.
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button
                  type="button"
                  variant="outline"
                  disabled={disabled}
                  onClick={() => onReturn(offer.tag)}
                >
                  Try a fresh problem
                </Button>
              </ItemActions>
            </Item>
          </li>
        ))}
      </ul>
    </section>
  )
}

export { returnRequest, ReturnOffers }
