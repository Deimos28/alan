// Fixed workspace shared with typed arrays for the optional browser microbenchmark.
const LIMIT: usize = 100_000;
static mut DATA: [u32; LIMIT * 3] = [0; LIMIT * 3];

#[no_mangle]
pub extern "C" fn base() -> *mut u32 {
    std::ptr::addr_of_mut!(DATA).cast()
}

#[no_mangle]
pub extern "C" fn classify(n: usize, threshold: u32) {
    assert!(n <= LIMIT);
    // SAFETY: single-threaded module, no imports or reentrancy. Arrays are disjoint.
    let data = unsafe { std::slice::from_raw_parts_mut(base(), LIMIT * 3) };
    for i in 0..n {
        data[2 * n + i] = if data[i] < threshold {
            0
        } else {
            1 + u32::from(data[n + i] >= 200)
        };
    }
}
