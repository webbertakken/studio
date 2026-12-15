// Rules: models-and-profiles.md ("Parameters"): controls drawn from a model's schema, each marked at its default and
// saying it, an override beside the original, set and reset from the control.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { ParameterLevel, ParameterValues } from '../../../shared/types/modelParameters'
import { musicParameters } from '../../../test/musicParameters'
import { ParameterControls } from './parameterControls'
import { TypedParameters } from './typedParameters'

const renderControls = (level: ParameterLevel, overrides: ParameterValues = {}) => {
  const onSetDefault = vi.fn(async () => null)
  const seen: Array<Readonly<Record<string, string>>> = []
  const Harness = () => {
    const [values, setValues] = useState<Readonly<Record<string, string>>>({})
    return (
      <ParameterControls
        parameters={musicParameters(overrides)}
        level={level}
        values={values}
        onValues={(next) => {
          seen.push(next)
          setValues(next)
        }}
        onSetDefault={onSetDefault}
      />
    )
  }
  render(<Harness />)
  return { onSetDefault, seen }
}

const fieldOf = (label: string): HTMLElement => {
  const field = screen.getByLabelText(label).closest('.parameter-field')
  if (!(field instanceof HTMLElement)) throw new Error(`no field for ${label}`)
  return field
}

describe('ParameterControls', () => {
  it('draws the basic parameters only at the basic level', () => {
    renderControls('basic')
    expect(screen.getByLabelText('Write a score first')).toBeTruthy()
    expect(screen.queryByLabelText('Guidance')).toBeNull()
  })

  it('draws the advanced ones in their groups, each at its default and saying it', () => {
    renderControls('advanced')
    const audio = screen.getByRole('group', { name: 'Audio' })
    const guidance = within(audio).getByLabelText<HTMLInputElement>('Guidance')
    expect(guidance.placeholder).toBe('1')
    expect(guidance.min).toBe('1')
    expect(guidance.max).toBe('20')
    expect(within(fieldOf('Guidance')).getByText('default')).toBeTruthy()
    expect(within(fieldOf('Guidance')).getByText('Default 1')).toBeTruthy()
    expect(within(audio).getByRole('option', { name: 'ab3 (default)' })).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Plan' })).toBeTruthy()
    expect(screen.queryByLabelText('Write a score first')).toBeNull()
  })

  it('drops the default mark for another value, and makes it the default when asked', async () => {
    const { onSetDefault, seen } = renderControls('advanced')
    await userEvent.type(screen.getByLabelText('Guidance'), '5')
    expect(seen.at(-1)).toEqual({ cfg_scale: '5' })
    expect(within(fieldOf('Guidance')).queryByText('default')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Make 5 the default for Guidance' }))
    expect(onSetDefault).toHaveBeenCalledWith('cfg_scale', 5)
  })

  it('shows an override beside the original default, and resets it', async () => {
    const { onSetDefault } = renderControls('advanced', { cfg_scale: 3 })
    const field = fieldOf('Guidance')
    expect(screen.getByLabelText<HTMLInputElement>('Guidance').placeholder).toBe('3')
    expect(within(field).getByText('default')).toBeTruthy()
    expect(within(field).getByText("Default 3, set for the team; the model's is 1")).toBeTruthy()
    await userEvent.click(within(field).getByRole('button', { name: 'Reset Guidance to 1' }))
    expect(onSetDefault).toHaveBeenCalledWith('cfg_scale', null)
  })

  it('switches a toggle off from its default on', async () => {
    const { seen } = renderControls('basic')
    const toggle = screen.getByLabelText<HTMLInputElement>('Write a score first')
    expect(toggle.checked).toBe(true)
    expect(within(fieldOf('Write a score first')).getByText('default')).toBeTruthy()
    await userEvent.click(toggle)
    expect(seen.at(-1)).toEqual({ abc: 'off' })
    expect(within(fieldOf('Write a score first')).queryByText('default')).toBeNull()
  })

  it('says why a default could not be kept', async () => {
    const onSetDefault = vi.fn(async () => 'only a member may')
    render(
      <ParameterControls
        parameters={musicParameters()}
        level="advanced"
        values={{ cfg_scale: '5' }}
        onValues={() => undefined}
        onSetDefault={onSetDefault}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Make 5 the default for Guidance' }))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'only a member may')
  })
})

describe('TypedParameters', () => {
  it('counts the values set, an empty one left to its default', () => {
    expect(TypedParameters.count({ cfg_scale: '5', sampler: ' ', abc: 'off' })).toBe(2)
  })

  it('reads the set values for the model, each as it takes it', () => {
    expect(
      TypedParameters.read(musicParameters(), { cfg_scale: '5', abc: 'off', sampler: '' }),
    ).toEqual({ ok: true, value: { cfg_scale: 5, abc: false } })
  })

  it('says why a value does not fit, or names one the model does not take', () => {
    expect(TypedParameters.read(musicParameters(), { cfg_scale: '50' })).toEqual({
      ok: false,
      violation:
        'Guidance (cfg_scale) is a number from 1 to 20, not 50; leave it empty for the default.',
    })
    expect(TypedParameters.read(musicParameters(), { steps: '8' })).toEqual({
      ok: false,
      violation: 'This model has no steps; send the options back to their defaults.',
    })
  })
})
