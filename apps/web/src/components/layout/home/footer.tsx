import { Link } from '@tanstack/react-router'
import { ContactEmail } from './contact'

export const Footer = () => {
    return (
        <div className='w-full py-10 bg-gray-900 text-white'>
            <div className='container mx-auto px-4'>
                <div className='grid lg:grid-cols-3 gap-10'>
                    <div className='flex flex-col gap-4'>
                        <h2 className='text-3xl font-bold'>SailViz</h2>
                        <p className='text-sm text-gray-400'>Race management for sailing clubs</p>
                        <p className='text-sm text-gray-400'>Gloucestershire, UK</p>
                    </div>
                    <div className='flex flex-col gap-2'>
                        <h3 className='text-lg font-semibold'>Quick Links</h3>
                        <Link to='/' className='text-sm text-gray-300 hover:text-white'>
                            Home
                        </Link>
                        <Link to='/Pricing' className='text-sm text-gray-300 hover:text-white'>
                            Pricing
                        </Link>
                        <Link to='/Pricing' hash='contact' className='text-sm text-gray-300 hover:text-white'>
                            Set up your club
                        </Link>
                        <Link to='/Register' className='text-sm text-gray-300 hover:text-white'>
                            Create a sailor account
                        </Link>
                    </div>
                    <div className='flex flex-col gap-2'>
                        <h3 className='text-lg font-semibold'>Get in Touch</h3>
                        <ContactEmail />
                    </div>
                </div>
                <div className='mt-10 text-center text-sm text-gray-500'>© {new Date().getFullYear()} SailViz. All rights reserved.</div>
            </div>
        </div>
    )
}
