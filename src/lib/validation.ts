import { z } from 'zod';
import { parseMoneyToPaise, parseOptionalAmount } from './money';

const positiveMoney = z.string().trim().refine(
  value => parseMoneyToPaise(value) > 0,
  'Enter a positive amount with at most two decimal places'
);

const AMOUNT_HELP = 'Enter an amount above 0, or leave it empty';
const optionalAmount = z.string().refine(value => parseOptionalAmount(value) !== undefined, AMOUNT_HELP);

/** "All" is the built-in group with every active member. */
export const isReservedGroupName = (name: string) => name.trim().toLowerCase() === 'all';

export const createTripSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  kind: z.enum(['TRIP', 'PARTY', 'WEDDING', 'GIFT', 'HOME', 'OTHER']),
  note: z.string().optional(),
  currency: z.literal('INR'),
  perHead: optionalAmount,
  groups: z.array(z.object({ name: z.string().trim().max(60), amount: optionalAmount })).superRefine((groups, context) => {
    groups.forEach((group, index) => {
      const problem = !group.name ? (group.amount.trim() ? 'Enter a group name' : '')
        : isReservedGroupName(group.name) ? 'Choose another name. All is built in'
          : groups.findIndex(other => other.name.toLowerCase() === group.name.toLowerCase()) < index ? 'This name is used twice' : '';
      if (problem) context.addIssue({ code: 'custom', message: problem, path: [index, 'name'] });
    });
  }),
  startDate: z.date().optional(),
  endDate: z.date().optional(),
}).refine(
  (data) => {
    if (data.startDate && data.endDate) {
      return data.startDate <= data.endDate;
    }
    return true;
  },
  { message: "End date cannot be before start date", path: ["endDate"] }
);

export const addFundSchema = z.object({
  memberId: z.string().uuid('Please select a valid member'),
  amountString: positiveMoney,
  note: z.string().optional(),
});

export const expenseSplitSchema = z.object({
  memberId: z.string().uuid(),
  amountPaise: z.number().int().min(0),
});

export const createExpenseSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  amountString: positiveMoney,
  expenseDate: z.date(),
  paymentSource: z.enum(['TRIP_WALLET', 'MEMBER']),
  paidByMemberId: z.string().uuid().optional().nullable(),
  splitMethod: z.enum(['EQUAL', 'CUSTOM']),
  payerMode: z.enum(['SINGLE', 'MULTIPLE']),
  note: z.string().optional(),
  splits: z.array(expenseSplitSchema).optional(),
  payers: z.array(expenseSplitSchema).optional(),
  isPaid: z.boolean(),
  categoryId: z.string().uuid().optional().nullable(),
  cashMemberId: z.string().uuid().optional().nullable(),
}).refine(
  (data) => {
    if (data.paymentSource === 'MEMBER') {
      if (data.payerMode === 'SINGLE' && !data.paidByMemberId) return false;
    }
    return true;
  },
  { message: "Valid payer(s) must be selected when payment source is members", path: ["paidByMemberId"] }
);
