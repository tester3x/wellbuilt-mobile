import {accountSwitchNotice} from '../accountSwitchNotice';
test('names both accounts without deleting or reassigning pending work',()=>{
  expect(accountSwitchNotice('MBiPhone','MikeS24')).toContain('saved work for MBiPhone. Suite is signed in as MikeS24');
  expect(accountSwitchNotice('','')).toContain('the previous account');
});
