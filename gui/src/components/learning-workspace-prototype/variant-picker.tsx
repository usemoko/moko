import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'

import type { ScenarioKey, VariantKey } from './prototype-model'
import { SCENARIOS, VARIANTS } from './prototype-options'

interface PickerOption {
  id: string
  name: string
  position?: string
}

interface PickerGroupProps {
  id: string
  heading: string
  options: PickerOption[]
  activeId: string
  activeButtonRef?: RefObject<HTMLButtonElement | null>
  onSelect: (id: string) => void
}

interface VariantPickerProps {
  variant: VariantKey
  scenario: ScenarioKey
  position: string
  summary: string
  status: string
  hidden: boolean
  onVariant: (variant: VariantKey) => void
  onScenario: (scenario: ScenarioKey) => void
  onShow: () => void
}

function ArrowIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" width="12" height="12" fill="none">
      <path
        d="M3 3v4a3 3 0 0 0 3 3h7m-3-3 3 3-3 3"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function ChevronIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" width="12" height="12" fill="none">
      <path
        d="m4 6 4 4 4-4"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function PickerGroup({
  id,
  heading,
  options,
  activeId,
  activeButtonRef,
  onSelect,
}: PickerGroupProps) {
  return (
    <fieldset className="variant-picker-group" aria-labelledby={id}>
      <span className="variant-picker-heading" id={id}>
        <ArrowIcon />
        {heading}
      </span>
      {options.map((option) => (
        <button
          key={option.id}
          ref={option.id === activeId ? activeButtonRef : undefined}
          type="button"
          data-variant={option.id}
          aria-pressed={option.id === activeId}
          title={option.position}
          onClick={() => onSelect(option.id)}
        >
          {option.name}
        </button>
      ))}
    </fieldset>
  )
}

function PickerState({
  position,
  summary,
  status,
}: Pick<VariantPickerProps, 'position' | 'summary' | 'status'>) {
  return (
    <div className="variant-picker-state">
      <strong>{position}</strong>
      <p>{summary}</p>
      <output>{status}</output>
      <span>← → variants · H hides picker</span>
    </div>
  )
}

function DesktopPicker(props: VariantPickerProps) {
  const activeButtonRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!props.hidden && activeButtonRef.current?.dataset.variant === props.variant) {
      activeButtonRef.current.scrollIntoView({ block: 'nearest' })
    }
  }, [props.hidden, props.variant])
  return (
    <nav className="variant-picker" aria-label="Variants" hidden={props.hidden}>
      <PickerGroup
        id="variants-structure"
        heading="Structure"
        options={VARIANTS}
        activeId={props.variant}
        activeButtonRef={activeButtonRef}
        onSelect={(id) => props.onVariant(id as VariantKey)}
      />
      <PickerGroup
        id="variants-scenario"
        heading="Walkthrough"
        options={SCENARIOS}
        activeId={props.scenario}
        onSelect={(id) => props.onScenario(id as ScenarioKey)}
      />
      <PickerState position={props.position} summary={props.summary} status={props.status} />
    </nav>
  )
}

function PickerSelect({
  label,
  group,
  value,
  options,
  onChange,
}: {
  label: string
  group: string
  value: string
  options: PickerOption[]
  onChange: (value: string) => void
}) {
  return (
    <label>
      {label}
      <span className="variant-picker-select">
        <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
          <optgroup label={group}>
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </optgroup>
        </select>
        <ChevronIcon />
      </span>
    </label>
  )
}

function MobilePicker(props: VariantPickerProps) {
  return (
    <div className="variant-picker-mobile" hidden={props.hidden}>
      <PickerSelect
        label="Variant"
        group="Structure"
        value={props.variant}
        options={VARIANTS}
        onChange={(id) => props.onVariant(id as VariantKey)}
      />
      <PickerSelect
        label="Walkthrough"
        group="Scenario"
        value={props.scenario}
        options={SCENARIOS}
        onChange={(id) => props.onScenario(id as ScenarioKey)}
      />
      <p>{props.summary}</p>
      <output>{props.status}</output>
    </div>
  )
}

function VariantPicker(props: VariantPickerProps) {
  return (
    <>
      <DesktopPicker
        variant={props.variant}
        scenario={props.scenario}
        position={props.position}
        summary={props.summary}
        status={props.status}
        hidden={props.hidden}
        onVariant={props.onVariant}
        onScenario={props.onScenario}
        onShow={props.onShow}
      />
      <MobilePicker
        variant={props.variant}
        scenario={props.scenario}
        position={props.position}
        summary={props.summary}
        status={props.status}
        hidden={props.hidden}
        onVariant={props.onVariant}
        onScenario={props.onScenario}
        onShow={props.onShow}
      />
      {props.hidden ? (
        <button className="variant-picker-show" type="button" onClick={props.onShow}>
          Variants (H)
        </button>
      ) : undefined}
    </>
  )
}

export { VariantPicker }
