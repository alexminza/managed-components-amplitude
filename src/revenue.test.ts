import { expect, it } from 'vitest'
import { setup } from './test-utils'

// https://github.com/managed-components/amplitude/issues/21
// https://amplitude.com/docs/data/sources/instrument-checkout-funnel#checkout-event-spec
const products = [{ product_id: 'example-product', price: 30, quantity: 1 }]

it.each([
  {
    checkout_id: 'example-checkout',
    currency: 'USD',
    value: 30,
    products,
  },
  { total: 30, products },
  { value: 30, revenue: 25, revenueType: 'Purchase', products },
])('keeps checkout amounts in event properties only (%j)', async fields => {
  const { emit, events } = await setup()
  await emit('ecommerce', { ecommerce: fields }, 'Checkout Started')

  expect(events[0].event_properties).toMatchObject(fields)
  // https://github.com/managed-components/amplitude/issues/21#issuecomment-8231815520
  if (!('revenue' in fields)) {
    expect(events[0].event_properties).not.toHaveProperty('revenue')
    expect(events[0].event_properties).not.toHaveProperty('revenueType')
  }
  expect(events[0].currency).toBe(fields.currency)
  expect(events[0]).not.toHaveProperty('revenue')
  expect(events[0]).not.toHaveProperty('revenueType')
  expect(events[0]).not.toHaveProperty('productId')
})

// HTTP V2 requires an amount or price and quantity with productId and revenueType.
// https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys
it('omits transaction fields when an order has no amount', async () => {
  const { emit, events } = await setup()
  await emit('ecommerce', { products }, 'Order Completed')

  expect(events[0]).not.toHaveProperty('revenue')
  expect(events[0]).not.toHaveProperty('revenueType')
  expect(events[0]).not.toHaveProperty('productId')
})

// Currency coverage for https://github.com/managed-components/amplitude/issues/18
// https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys
it.each([
  ['Order Completed', { revenue: 25, total: 30 }, 25, 'Purchase'],
  ['Order Completed', { revenue: 0, total: 30 }, 0, 'Purchase'],
  ['Order Completed', { total: 0, value: 25 }, 0, 'Purchase'],
  ['Order Completed', { total: 30, value: 25 }, 30, 'Purchase'],
  ['Order Refunded', { value: -10 }, -10, 'Refund'],
  ['Order Refunded', { revenue: -10 }, -10, 'Refund'],
])('reports %s revenue for %j', async (name, fields, revenue, revenueType) => {
  const { emit, events } = await setup()
  await emit('ecommerce', { ...fields, products, currency: 'EUR' }, name)

  expect(events[0]).toMatchObject({
    revenue,
    revenueType,
    currency: 'EUR',
    productId: products[0].product_id,
  })
  expect(events[0].event_properties).toMatchObject({
    ...fields,
    currency: 'EUR',
    revenue,
    revenueType,
  })
})

it('maps ordinary event revenue and revenueType independently', async () => {
  const { emit, events } = await setup()
  const event = { event_type: 'renewal', revenue: 10, currency: 'GBP' }
  await emit('event', event)
  await emit('event', { ...event, revenue: 0, revenueType: 'Recurring' })
  await emit('event', { event_type: 'signup' })

  expect(events[0]).toMatchObject(event)
  expect(events[0]).not.toHaveProperty('revenueType')
  expect(events[1].revenue).toBe(0)
  expect(events[1].revenueType).toBe('Recurring')
  expect(events[2]).not.toHaveProperty('currency')
})

// https://github.com/managed-components/amplitude/issues/18
// https://developers.cloudflare.com/zaraz/web-api/ecommerce/#product-viewed
// https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys
it('uppercases only the native currency code', async () => {
  const { emit, events } = await setup()
  const ecommerce = { currency: 'usd', revenue: 5, products: [] }
  await emit('ecommerce', { ecommerce }, 'Order Completed')
  await emit('event', { event_type: 'renewal', currency: 'gbp', revenue: 5 })
  expect(events[0]).toMatchObject({
    currency: 'USD',
    event_properties: { currency: 'usd' },
  })
  expect(events[1]).toMatchObject({
    currency: 'GBP',
    event_properties: { currency: 'gbp' },
  })
})
