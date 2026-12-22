import { test } from 'node:test'
import assert from 'node:assert/strict'
import { presignQuery } from './r2.ts'

// AWS's worked example for a presigned GET ("Authenticating Requests: Using
// Query Parameters", S3 API reference). If this drifts, every R2 call 403s.
test('presignQuery reproduces the AWS SigV4 presigned-URL example', () => {
  const q = presignQuery({
    method: 'GET',
    host: 'examplebucket.s3.amazonaws.com',
    path: '/test.txt',
    region: 'us-east-1',
    accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
    secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    expiresSeconds: 86400,
    date: new Date('2013-05-24T00:00:00Z'),
  })
  assert.match(q, /X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404$/)
})
